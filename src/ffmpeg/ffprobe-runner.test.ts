import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'

import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { describe, expect, it, vi } from 'vitest'

import {
  FFPROBE_MAX_OUTPUT_BYTES,
  FFPROBE_TERMINATION_GRACE_MS,
  FFPROBE_TIMEOUT_MS,
  probeVideo,
  type FfprobeChild,
  type FfprobeOutput,
  type FfprobeSpawn,
  type FfprobeTimers
} from './ffprobe-runner.js'

const validJson = JSON.stringify({
  format: { duration: '1', size: '2929' },
  streams: [
    {
      index: 0,
      codec_type: 'video',
      codec_name: 'h264',
      width: 16,
      height: 16,
      avg_frame_rate: '25/1'
    },
    {
      index: 1,
      codec_type: 'audio',
      codec_name: 'aac',
      channels: 1
    }
  ]
})

class FakeOutput implements FfprobeOutput {
  private readonly dataListeners = new Set<(chunk: unknown) => void>()
  synchronousChunk: Buffer | undefined

  on(event: 'data', listener: (chunk: unknown) => void): this {
    void event
    this.dataListeners.add(listener)
    if (this.synchronousChunk !== undefined) {
      listener(this.synchronousChunk)
    }
    return this
  }

  removeListener(event: 'data', listener: (chunk: unknown) => void): this {
    void event
    this.dataListeners.delete(listener)
    return this
  }

  write(chunk: unknown): void {
    for (const listener of this.dataListeners) {
      listener(chunk)
    }
  }

  listenerCount(): number {
    return this.dataListeners.size
  }
}

class FakeChild extends EventEmitter implements FfprobeChild {
  readonly stdout = new FakeOutput()
  readonly stderr = new FakeOutput()
  readonly kill = vi.fn<(signal?: NodeJS.Signals) => boolean>(() => true)
}

interface TimerEntry {
  readonly callback: () => void
  readonly delay: number
  active: boolean
}

class ManualTimers implements FfprobeTimers {
  readonly entries: TimerEntry[] = []
  readonly setTimeout = vi.fn((callback: () => void, delay: number): (() => void) => {
    const entry = { callback, delay, active: true }
    this.entries.push(entry)
    return () => {
      entry.active = false
    }
  })

  runNext(expectedDelay: number): void {
    const entry = this.entries.find((candidate) => candidate.active)
    if (entry === undefined) {
      throw new Error('expected an active timer')
    }
    expect(entry.delay).toBe(expectedDelay)
    entry.active = false
    entry.callback()
  }

  activeCount(): number {
    return this.entries.filter((entry) => entry.active).length
  }
}

interface SpawnHarness {
  readonly child: FakeChild
  readonly spawn: ReturnType<typeof vi.fn<FfprobeSpawn>>
  readonly timers: ManualTimers
}

const createHarness = (): SpawnHarness => {
  const child = new FakeChild()
  return {
    child,
    spawn: vi.fn<FfprobeSpawn>(() => child),
    timers: new ManualTimers()
  }
}

const runProbe = (
  harness: SpawnHarness,
  overrides: { readonly path?: string; readonly signal?: AbortSignal } = {}
) =>
  probeVideo(overrides.path ?? '/private/videos/tiny-video.mp4', {
    ffprobePath: '/bundled/ffprobe',
    spawn: harness.spawn,
    timers: harness.timers,
    ...(overrides.signal === undefined ? {} : { signal: overrides.signal })
  })

const emitSuccess = (child: FakeChild, output = validJson): void => {
  child.stdout.write(output)
  child.emit('close', 0, null)
}

const expectNotSettled = async (promise: Promise<unknown>): Promise<void> => {
  let settled = false
  void promise.then(() => {
    settled = true
  })
  await Promise.resolve()
  expect(settled).toBe(false)
}

const trackAbortListeners = (signal: AbortSignal) => ({
  add: vi.spyOn(signal, 'addEventListener'),
  remove: vi.spyOn(signal, 'removeEventListener')
})

describe('probeVideo', () => {
  it('uses fixed arguments and disables shell execution', async () => {
    const harness = createHarness()
    const result = runProbe(harness)
    emitSuccess(harness.child)
    await result

    expect(harness.spawn).toHaveBeenCalledExactlyOnceWith(
      '/bundled/ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        '/private/videos/tiny-video.mp4'
      ],
      { shell: false, windowsHide: true }
    )
  })

  it('returns normalized metadata for successful JSON', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const result = runProbe(harness, { signal: controller.signal })
    emitSuccess(harness.child)

    await expect(result).resolves.toEqual({
      ok: true,
      value: {
        filename: 'tiny-video.mp4',
        sizeBytes: 2929,
        durationSeconds: 1,
        width: 16,
        height: 16,
        fps: 25,
        codec: 'h264',
        audioStreams: [{ index: 1, codec: 'aac', channels: 1 }]
      }
    })
    expect(harness.timers.activeCount()).toBe(0)
    expect(abortListeners.add).toHaveBeenCalledOnce()
    expect(abortListeners.remove).toHaveBeenCalledOnce()
  })

  it.each([
    [String.raw`C:\private\videos\tiny-video.mp4`, 'tiny-video.mp4'],
    [String.raw`\\server\share\videos\tiny-video.mp4`, 'tiny-video.mp4'],
    [String.raw`//server/share\videos\tiny-video.mp4`, 'tiny-video.mp4'],
    ['/private/videos/tiny\\video.mp4', 'tiny\\video.mp4']
  ])('extracts the display filename from %s', async (inputPath, expectedFilename) => {
    const harness = createHarness()
    const result = runProbe(harness, { path: inputPath })
    emitSuccess(harness.child)

    await expect(result).resolves.toMatchObject({
      ok: true,
      value: { filename: expectedFilename }
    })
  })

  it('does not spawn when already aborted', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    controller.abort()

    await expect(runProbe(harness, { signal: controller.signal })).resolves.toEqual({
      ok: false,
      error: { code: 'cancelled', message: 'Video inspection was cancelled.' }
    })
    expect(harness.spawn).not.toHaveBeenCalled()
  })

  it('terminates on runtime cancellation and waits for close', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const result = runProbe(harness, { signal: controller.signal })

    controller.abort()
    await expectNotSettled(result)
    expect(harness.child.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM')
    harness.child.emit('close', null, 'SIGTERM')

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'cancelled', message: 'Video inspection was cancelled.' }
    })
    expect(abortListeners.add).toHaveBeenCalledOnce()
    expect(abortListeners.remove).toHaveBeenCalledOnce()
  })

  it('records timeout, sends SIGTERM, and waits for close', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const result = runProbe(harness, { signal: controller.signal })

    harness.timers.runNext(FFPROBE_TIMEOUT_MS)
    await expectNotSettled(result)
    expect(harness.child.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM')
    expect(harness.child.stdout.listenerCount()).toBe(1)
    expect(harness.child.stderr.listenerCount()).toBe(1)
    harness.child.emit('close', null, 'SIGTERM')

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-timeout', message: 'Video inspection timed out.' }
    })
    expect(abortListeners.add).toHaveBeenCalledOnce()
    expect(abortListeners.remove).toHaveBeenCalledOnce()
  })

  it.each(['stdout', 'stderr'] as const)(
    'records %s overflow and preserves it across a successful close race',
    async (streamName) => {
      const harness = createHarness()
      const result = runProbe(harness)

      harness.child[streamName].write(Buffer.alloc(FFPROBE_MAX_OUTPUT_BYTES + 1))
      await expectNotSettled(result)
      harness.child.emit('close', 0, null)

      await expect(result).resolves.toEqual({
        ok: false,
        error: {
          code: 'probe-output-too-large',
          message: 'Video inspection produced too much output.'
        }
      })
    }
  )

  it('returns probe-failed after bounded kill denial and keeps a reaper', async () => {
    const harness = createHarness()
    harness.child.kill.mockReturnValue(false)
    const result = runProbe(harness)

    harness.timers.runNext(FFPROBE_TIMEOUT_MS)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)
    expect(harness.child.kill).toHaveBeenNthCalledWith(1, 'SIGTERM')
    expect(harness.child.kill).toHaveBeenNthCalledWith(2, 'SIGKILL')
    await expectNotSettled(result)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(harness.timers.activeCount()).toBe(0)
    expect(harness.child.listenerCount('error')).toBe(1)
    expect(harness.child.listenerCount('close')).toBe(1)
    expect(harness.child.stdout.listenerCount()).toBe(1)
    expect(harness.child.stderr.listenerCount()).toBe(1)
  })

  it('keeps termination bounded when kill throws', async () => {
    const harness = createHarness()
    harness.child.kill.mockImplementation(() => {
      throw new Error('unsupported signal')
    })
    const result = runProbe(harness)

    harness.timers.runNext(FFPROBE_TIMEOUT_MS)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)

    await expect(result).resolves.toMatchObject({
      ok: false,
      error: { code: 'probe-failed' }
    })
  })

  it('ignores kill-generated errors while waiting for close', async () => {
    const harness = createHarness()
    const result = runProbe(harness)

    harness.timers.runNext(FFPROBE_TIMEOUT_MS)
    harness.child.emit('error', new Error('kill ESRCH /private/videos/tiny-video.mp4'))
    await expectNotSettled(result)
    harness.child.emit('close', null, 'SIGTERM')

    await expect(result).resolves.toMatchObject({
      ok: false,
      error: { code: 'probe-timeout' }
    })
  })

  it('maps a spawn error and waits for close without leaking details', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const result = runProbe(harness, { signal: controller.signal })
    harness.child.emit('error', new Error('failed for /private/videos/tiny-video.mp4'))
    await expectNotSettled(result)
    harness.child.emit('close', -2, null)

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(abortListeners.add).toHaveBeenCalledOnce()
    expect(abortListeners.remove).toHaveBeenCalledOnce()
  })

  it('does not register abort handling when spawn throws synchronously', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    harness.spawn.mockImplementation(() => {
      throw new Error('cannot execute /bundled/ffprobe')
    })

    await expect(runProbe(harness, { signal: controller.signal })).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(abortListeners.add).not.toHaveBeenCalled()
    expect(abortListeners.remove).not.toHaveBeenCalled()
  })

  it('maps non-zero close to a path-free probe failure', async () => {
    const harness = createHarness()
    const result = runProbe(harness)
    harness.child.stderr.write('secret raw process output')
    harness.child.emit('close', 1, null)

    const outcome = await result
    expect(outcome).toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(JSON.stringify(outcome)).not.toContain('secret')
  })

  it.each([
    ['invalid JSON', '{broken'],
    ['invalid metadata', JSON.stringify({ format: {}, streams: [] })]
  ])('maps %s to malformed metadata', async (_name, output) => {
    const harness = createHarness()
    const result = runProbe(harness)
    emitSuccess(harness.child, output)

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'malformed-metadata', message: 'Video metadata is invalid.' }
    })
  })

  it('handles data emitted synchronously during stream listener registration', async () => {
    const harness = createHarness()
    harness.child.stdout.synchronousChunk = Buffer.from(validJson)

    const result = runProbe(harness)
    harness.child.emit('close', 0, null)

    await expect(result).resolves.toMatchObject({ ok: true })
  })

  it('handles timers that invoke callbacks before returning a handle', async () => {
    const harness = createHarness()
    const cancelTimer = vi.fn()
    const synchronousTimers: FfprobeTimers = {
      setTimeout: vi.fn((callback: () => void): (() => void) => {
        callback()
        return cancelTimer
      })
    }

    const result = probeVideo('/private/videos/tiny-video.mp4', {
      ffprobePath: '/bundled/ffprobe',
      spawn: harness.spawn,
      timers: synchronousTimers
    })

    await expect(result).resolves.toMatchObject({
      ok: false,
      error: { code: 'probe-failed' }
    })
    expect(cancelTimer).toHaveBeenCalled()
  })

  it('reaps the child when the initial timer adapter throws', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const throwingTimers: FfprobeTimers = {
      setTimeout: vi.fn(() => {
        throw new Error('timer unavailable')
      })
    }

    const result = probeVideo('/private/videos/tiny-video.mp4', {
      ffprobePath: '/bundled/ffprobe',
      spawn: harness.spawn,
      timers: throwingTimers,
      signal: controller.signal
    })

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(harness.child.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL')
    expect(abortListeners.add).toHaveBeenCalledOnce()
    expect(abortListeners.remove).toHaveBeenCalledOnce()
    expect(harness.child.listenerCount('error')).toBe(1)
    expect(harness.child.listenerCount('close')).toBe(1)
    expect(harness.child.stdout.listenerCount()).toBe(1)
    expect(harness.child.stderr.listenerCount()).toBe(1)

    harness.child.stdout.write('late output')
    harness.child.emit('error', new Error('late timer failure error'))
    harness.child.emit('close', null, 'SIGKILL')

    expect(harness.child.listenerCount('error')).toBe(0)
    expect(harness.child.listenerCount('close')).toBe(0)
    expect(harness.child.stdout.listenerCount()).toBe(0)
    expect(harness.child.stderr.listenerCount()).toBe(0)
  })

  it('reaps the child when a termination timer adapter throws', async () => {
    const harness = createHarness()
    let timeoutCallback: (() => void) | undefined
    let registrationCount = 0
    const throwingTimers: FfprobeTimers = {
      setTimeout: vi.fn((callback: () => void): (() => void) => {
        registrationCount += 1
        if (registrationCount === 1) {
          timeoutCallback = callback
          return vi.fn()
        }
        throw new Error('termination timer unavailable')
      })
    }
    const result = probeVideo('/private/videos/tiny-video.mp4', {
      ffprobePath: '/bundled/ffprobe',
      spawn: harness.spawn,
      timers: throwingTimers
    })

    timeoutCallback?.()

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(harness.child.kill).toHaveBeenNthCalledWith(1, 'SIGTERM')
    expect(harness.child.kill).toHaveBeenNthCalledWith(2, 'SIGKILL')
    expect(harness.child.listenerCount('error')).toBe(1)
    expect(harness.child.stdout.listenerCount()).toBe(1)

    harness.child.stderr.write('late stderr')
    harness.child.emit('error', new Error('late kill error'))
    harness.child.emit('close', null, 'SIGKILL')

    expect(harness.child.listenerCount('error')).toBe(0)
    expect(harness.child.listenerCount('close')).toBe(0)
    expect(harness.child.stdout.listenerCount()).toBe(0)
    expect(harness.child.stderr.listenerCount()).toBe(0)
  })

  it('does not attach abort handling after synchronous overflow reaches reaping', async () => {
    const harness = createHarness()
    const controller = new AbortController()
    const abortListeners = trackAbortListeners(controller.signal)
    const cancelTimer = vi.fn()
    const synchronousTimers: FfprobeTimers = {
      setTimeout: vi.fn((callback: () => void): (() => void) => {
        callback()
        return cancelTimer
      })
    }
    harness.child.stdout.synchronousChunk = Buffer.alloc(FFPROBE_MAX_OUTPUT_BYTES + 1)

    const result = probeVideo('/private/videos/tiny-video.mp4', {
      ffprobePath: '/bundled/ffprobe',
      spawn: harness.spawn,
      timers: synchronousTimers,
      signal: controller.signal
    })

    await expect(result).resolves.toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
    expect(abortListeners.add).not.toHaveBeenCalled()
    expect(abortListeners.remove).not.toHaveBeenCalled()
    expect(harness.child.stdout.listenerCount()).toBe(1)
    expect(harness.child.stderr.listenerCount()).toBe(1)

    harness.child.emit('close', null, 'SIGKILL')
    expect(harness.child.stdout.listenerCount()).toBe(0)
    expect(harness.child.stderr.listenerCount()).toBe(0)
  })

  it('reaps late data, errors, and close after bounded fallback', async () => {
    const harness = createHarness()
    const result = runProbe(harness)
    let resolutionCount = 0
    void result.then(() => {
      resolutionCount += 1
    })

    harness.timers.runNext(FFPROBE_TIMEOUT_MS)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)
    harness.timers.runNext(FFPROBE_TERMINATION_GRACE_MS)
    await result
    await Promise.resolve()

    expect(resolutionCount).toBe(1)
    expect(harness.child.listenerCount('error')).toBe(1)
    expect(harness.child.listenerCount('close')).toBe(1)
    expect(harness.child.stdout.listenerCount()).toBe(1)
    expect(harness.child.stderr.listenerCount()).toBe(1)

    harness.child.stdout.write(Buffer.alloc(FFPROBE_MAX_OUTPUT_BYTES + 1))
    harness.child.stderr.write('late stderr')
    harness.child.emit('error', new Error('late kill error with /private/path'))
    harness.child.emit('close', 0, null)
    await Promise.resolve()

    expect(resolutionCount).toBe(1)
    expect(harness.child.listenerCount('error')).toBe(0)
    expect(harness.child.listenerCount('close')).toBe(0)
    expect(harness.child.stdout.listenerCount()).toBe(0)
    expect(harness.child.stderr.listenerCount()).toBe(0)
  })

  it('probes the tiny fixture with the bundled ffprobe', async () => {
    const fixturePath = fileURLToPath(
      new URL('../../tests/fixtures/tiny-video.mp4', import.meta.url)
    )

    await expect(
      probeVideo(fixturePath, { ffprobePath: ffprobeInstaller.path })
    ).resolves.toMatchObject({
      ok: true,
      value: {
        filename: 'tiny-video.mp4',
        width: 16,
        height: 16,
        fps: 25,
        codec: 'h264',
        audioStreams: [{ codec: 'aac', channels: 1 }]
      }
    })
  })
})
