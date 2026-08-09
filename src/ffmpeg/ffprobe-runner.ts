import { spawn as spawnProcess } from 'node:child_process'
import { basename, win32 } from 'node:path'
import type { MediaErrorCode, MediaResult, VideoMetadata } from '../shared/media.js'
import { normalizeProbeOutput } from './normalize-metadata.js'

export const FFPROBE_TIMEOUT_MS = 30_000
export const FFPROBE_MAX_OUTPUT_BYTES = 4 * 1024 * 1024
export const FFPROBE_TERMINATION_GRACE_MS = 500

export interface FfprobeOutput {
  on(event: 'data', listener: (chunk: unknown) => void): this
  removeListener(event: 'data', listener: (chunk: unknown) => void): this
}

export interface FfprobeChild {
  readonly stdout: FfprobeOutput
  readonly stderr: FfprobeOutput
  kill(signal?: NodeJS.Signals): boolean
  on(event: 'error', listener: (error: Error) => void): this
  on(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this
  removeListener(event: 'error', listener: (error: Error) => void): this
  removeListener(
    event: 'close',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void
  ): this
}

export interface FfprobeSpawnOptions {
  readonly shell: false
  readonly windowsHide: true
}

export type FfprobeSpawn = (
  command: string,
  args: readonly string[],
  options: FfprobeSpawnOptions
) => FfprobeChild

export interface FfprobeTimers {
  readonly setTimeout: (callback: () => void, delay: number) => () => void
}

export interface ProbeVideoOptions {
  readonly ffprobePath: string
  readonly signal?: AbortSignal
  readonly spawn?: FfprobeSpawn
  readonly timers?: FfprobeTimers
}

interface TimerRegistration {
  cancel?: () => void
  fired: boolean
}

interface TimerSlot {
  current: TimerRegistration | undefined
}

type RunnerState = 'running' | 'terminating' | 'reaping' | 'settled'

const defaultSpawn: FfprobeSpawn = (command, args, options) => spawnProcess(command, args, options)

const defaultTimers: FfprobeTimers = {
  setTimeout: (callback, delay) => {
    const handle = setTimeout(callback, delay)
    return () => {
      clearTimeout(handle)
    }
  }
}

const failure = (code: MediaErrorCode, message: string): MediaResult<VideoMetadata> => ({
  ok: false,
  error: { code, message }
})

const CANCELLED = failure('cancelled', 'Video inspection was cancelled.')
const PROBE_FAILED = failure('probe-failed', 'Video inspection failed.')
const PROBE_TIMEOUT = failure('probe-timeout', 'Video inspection timed out.')
const OUTPUT_TOO_LARGE = failure(
  'probe-output-too-large',
  'Video inspection produced too much output.'
)
const MALFORMED_METADATA = failure('malformed-metadata', 'Video metadata is invalid.')

const getDisplayFilename = (canonicalPath: string): string => {
  const isDrivePath = /^[A-Za-z]:[\\/]/u.test(canonicalPath)
  const isUncPath = /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+/u.test(canonicalPath)
  return isDrivePath || isUncPath ? win32.basename(canonicalPath) : basename(canonicalPath)
}

/**
 * The 30-second deadline always stops metadata processing and starts termination.
 * If the operating system denies both kill signals and no close event arrives
 * within the two bounded grace periods, the caller receives `probe-failed`; a
 * minimal reaper drains output and consumes errors until the child finally closes.
 * The child can outlive the deadline only as this OS-level kill-denial exception.
 */
export const probeVideo = (
  canonicalPath: string,
  options: ProbeVideoOptions
): Promise<MediaResult<VideoMetadata>> => {
  if (options.signal?.aborted === true) {
    return Promise.resolve(CANCELLED)
  }

  const spawn = options.spawn ?? defaultSpawn
  const timers = options.timers ?? defaultTimers
  const args = [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    canonicalPath
  ] as const

  let child: FfprobeChild
  try {
    child = spawn(options.ffprobePath, args, { shell: false, windowsHide: true })
  } catch {
    return Promise.resolve(PROBE_FAILED)
  }

  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = []
    const probeTimer: TimerSlot = { current: undefined }
    const terminationTimer: TimerSlot = { current: undefined }
    const forceKillTimer: TimerSlot = { current: undefined }
    let stdoutBytes = 0
    let stderrBytes = 0
    let state: RunnerState = 'running'
    let promiseResolved = false
    let terminationResult: MediaResult<VideoMetadata> | undefined
    let closeListenerAttached = false
    let errorListenerAttached = false
    let stdoutListenerAttached = false
    let stderrListenerAttached = false
    let abortListenerAttached = false

    const hasState = (expected: RunnerState): boolean => state === expected

    const cancelTimer = (slot: TimerSlot): void => {
      const registration = slot.current
      slot.current = undefined
      registration?.cancel?.()
    }

    const cleanup = (): void => {
      cancelTimer(probeTimer)
      cancelTimer(terminationTimer)
      cancelTimer(forceKillTimer)

      if (stdoutListenerAttached) {
        child.stdout.removeListener('data', onStdoutData)
        stdoutListenerAttached = false
      }
      if (stderrListenerAttached) {
        child.stderr.removeListener('data', onStderrData)
        stderrListenerAttached = false
      }
      if (errorListenerAttached) {
        child.removeListener('error', onError)
        errorListenerAttached = false
      }
      if (closeListenerAttached) {
        child.removeListener('close', onClose)
        closeListenerAttached = false
      }
      if (abortListenerAttached) {
        options.signal?.removeEventListener('abort', onAbort)
        abortListenerAttached = false
      }
    }

    const removeAbortListener = (): void => {
      if (abortListenerAttached) {
        options.signal?.removeEventListener('abort', onAbort)
        abortListenerAttached = false
      }
    }

    const resolveResult = (result: MediaResult<VideoMetadata>): void => {
      if (promiseResolved) {
        return
      }

      promiseResolved = true
      resolve(result)
    }

    const settle = (result: MediaResult<VideoMetadata>): void => {
      if (state === 'settled' || state === 'reaping') {
        return
      }

      state = 'settled'
      cleanup()
      resolveResult(result)
    }

    const reapAfterTimerFailure = (): void => {
      if (state === 'settled' || state === 'reaping') {
        return
      }

      state = 'reaping'
      terminationResult = PROBE_FAILED
      cancelTimer(probeTimer)
      cancelTimer(terminationTimer)
      cancelTimer(forceKillTimer)
      removeAbortListener()
      stdoutChunks.length = 0
      stdoutBytes = 0
      stderrBytes = 0
      sendSignal('SIGKILL')
      resolveResult(PROBE_FAILED)
    }

    const schedule = (slot: TimerSlot, callback: () => void, delay: number): void => {
      if (state === 'settled') {
        return
      }

      const registration: TimerRegistration = { fired: false }
      slot.current = registration

      try {
        const cancel = timers.setTimeout(() => {
          registration.fired = true
          if (slot.current === registration) {
            slot.current = undefined
          }
          callback()
        }, delay)
        registration.cancel = cancel

        if (registration.fired || slot.current !== registration) {
          cancel()
        }
      } catch {
        reapAfterTimerFailure()
      }
    }

    const sendSignal = (signal: NodeJS.Signals): void => {
      try {
        child.kill(signal)
      } catch {
        // A failed kill attempt still advances through the bounded termination states.
      }
    }

    const finishTermination = (): void => {
      if (state !== 'terminating') {
        return
      }

      state = 'reaping'
      cancelTimer(terminationTimer)
      cancelTimer(forceKillTimer)
      removeAbortListener()
      resolveResult(PROBE_FAILED)
    }

    const forceKill = (): void => {
      if (state !== 'terminating') {
        return
      }

      sendSignal('SIGKILL')
      if (hasState('terminating')) {
        schedule(forceKillTimer, finishTermination, FFPROBE_TERMINATION_GRACE_MS)
      }
    }

    const beginTermination = (result: MediaResult<VideoMetadata>): void => {
      if (state !== 'running') {
        return
      }

      state = 'terminating'
      terminationResult = result
      cancelTimer(probeTimer)
      removeAbortListener()
      stdoutChunks.length = 0
      stdoutBytes = 0
      stderrBytes = 0

      sendSignal('SIGTERM')
      if (hasState('terminating')) {
        schedule(terminationTimer, forceKill, FFPROBE_TERMINATION_GRACE_MS)
      }
    }

    const toBuffer = (chunk: unknown): Buffer =>
      Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))

    function onStdoutData(chunk: unknown): void {
      if (state !== 'running') {
        return
      }

      const buffer = toBuffer(chunk)
      stdoutBytes += buffer.byteLength
      if (stdoutBytes > FFPROBE_MAX_OUTPUT_BYTES) {
        beginTermination(OUTPUT_TOO_LARGE)
        return
      }
      stdoutChunks.push(buffer)
    }

    function onStderrData(chunk: unknown): void {
      if (state !== 'running') {
        return
      }

      stderrBytes += toBuffer(chunk).byteLength
      if (stderrBytes > FFPROBE_MAX_OUTPUT_BYTES) {
        beginTermination(OUTPUT_TOO_LARGE)
      }
    }

    function onError(): void {
      if (state === 'running') {
        beginTermination(PROBE_FAILED)
      }
    }

    function onClose(code: number | null): void {
      if (state === 'settled') {
        return
      }
      if (state === 'reaping') {
        state = 'settled'
        cleanup()
        return
      }
      if (state === 'terminating') {
        settle(terminationResult ?? PROBE_FAILED)
        return
      }
      if (code !== 0) {
        settle(PROBE_FAILED)
        return
      }

      try {
        const parsed: unknown = JSON.parse(
          Buffer.concat(stdoutChunks, stdoutBytes).toString('utf8')
        )
        const filename = getDisplayFilename(canonicalPath)
        const metadata = normalizeProbeOutput(parsed, { filename })
        settle({ ok: true, value: metadata })
      } catch {
        settle(MALFORMED_METADATA)
      }
    }

    function onAbort(): void {
      beginTermination(CANCELLED)
    }

    closeListenerAttached = true
    child.on('close', onClose)
    if (hasState('settled')) {
      cleanup()
      return
    }

    errorListenerAttached = true
    child.on('error', onError)
    if (hasState('settled')) {
      cleanup()
      return
    }

    stdoutListenerAttached = true
    child.stdout.on('data', onStdoutData)
    if (hasState('settled')) {
      cleanup()
      return
    }

    stderrListenerAttached = true
    child.stderr.on('data', onStderrData)
    if (hasState('settled')) {
      cleanup()
      return
    }

    if (options.signal !== undefined && hasState('running')) {
      abortListenerAttached = true
      options.signal.addEventListener('abort', onAbort, { once: true })
      if (options.signal.aborted) {
        onAbort()
      }
    }

    if (hasState('running')) {
      schedule(
        probeTimer,
        () => {
          beginTermination(PROBE_TIMEOUT)
        },
        FFPROBE_TIMEOUT_MS
      )
    }
  })
}
