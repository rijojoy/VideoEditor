import { constants } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'

import type {
  ImportedVideo,
  MediaErrorCode,
  MediaResult,
  RecentVideo,
  VideoMetadata
} from '../shared/media.js'
import type { MediaSessionDescriptor } from './media-session-registry.js'
import type { RecentVideoRecord, RecentVideoUpsert } from './recent-video-repository.js'

interface FileStat {
  isFile(): boolean
}

export interface MediaImportLogger {
  info(message: string): void
  error(message: string): void
}

export interface MediaImportServiceOptions {
  readonly realpath?: (path: string) => Promise<string>
  readonly stat?: (path: string) => Promise<FileStat>
  readonly access?: (path: string, mode: number) => Promise<void>
  readonly probe: (canonicalPath: string) => Promise<MediaResult<VideoMetadata>>
  readonly sessions: {
    create(canonicalPath: string): MediaSessionDescriptor
    remove(sessionId: string): boolean
  }
  readonly recents: {
    list(): Promise<readonly RecentVideo[]>
    upsert(input: RecentVideoUpsert): Promise<RecentVideoRecord>
    remove(id: string): Promise<void>
    find(id: string): Promise<RecentVideoRecord | null>
  }
  readonly monotonicNow?: () => number
  readonly logger?: MediaImportLogger
}

const MESSAGES: Readonly<Record<MediaErrorCode, string>> = {
  cancelled: 'Video import was cancelled.',
  'unsupported-file': 'The selected item is not a supported video.',
  'missing-file': 'The selected video is no longer available.',
  'unreadable-file': 'The selected video cannot be read.',
  'probe-timeout': 'Video inspection timed out.',
  'probe-failed': 'Video inspection failed.',
  'malformed-metadata': 'Video metadata is invalid.',
  'probe-output-too-large': 'Video inspection produced too much output.',
  'internal-error': 'Video import could not be completed.'
}

const failure = <T>(code: MediaErrorCode): MediaResult<T> => ({
  ok: false,
  error: { code, message: MESSAGES[code] }
})

const hasCode = (error: unknown, codes: readonly string[]): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof error.code === 'string' &&
  codes.includes(error.code)

export class MediaImportService {
  readonly #realpath: (path: string) => Promise<string>
  readonly #stat: (path: string) => Promise<FileStat>
  readonly #access: (path: string, mode: number) => Promise<void>
  readonly #probe: MediaImportServiceOptions['probe']
  readonly #sessions: MediaImportServiceOptions['sessions']
  readonly #recents: MediaImportServiceOptions['recents']
  readonly #monotonicNow: () => number
  readonly #logger: MediaImportLogger

  constructor(options: MediaImportServiceOptions) {
    this.#realpath = options.realpath ?? realpath
    this.#stat = options.stat ?? stat
    this.#access = options.access ?? access
    this.#probe = options.probe
    this.#sessions = options.sessions
    this.#recents = options.recents
    this.#monotonicNow = options.monotonicNow ?? performance.now.bind(performance)
    this.#logger = options.logger ?? { info: () => undefined, error: () => undefined }
  }

  async importPath(inputPath: string): Promise<MediaResult<ImportedVideo>> {
    const startedAt = this.#safeNow()
    let canonicalPath: string

    try {
      canonicalPath = await this.#realpath(inputPath)
      const fileStat = await this.#stat(canonicalPath)
      if (!fileStat.isFile()) {
        return this.#finishFailure('unsupported-file', startedAt)
      }
      await this.#access(canonicalPath, constants.R_OK)
    } catch (error) {
      const code = hasCode(error, ['ENOENT', 'ENOTDIR'])
        ? 'missing-file'
        : hasCode(error, ['EACCES', 'EPERM'])
          ? 'unreadable-file'
          : 'internal-error'
      return this.#finishFailure(code, startedAt)
    }

    let probeResult: MediaResult<VideoMetadata>
    try {
      probeResult = await this.#probe(canonicalPath)
    } catch {
      return this.#finishFailure('internal-error', startedAt)
    }
    if (!probeResult.ok) {
      const code = Object.hasOwn(MESSAGES, probeResult.error.code)
        ? probeResult.error.code
        : 'internal-error'
      return this.#finishFailure(code, startedAt)
    }

    let session: MediaSessionDescriptor
    try {
      session = this.#sessions.create(canonicalPath)
    } catch {
      return this.#finishFailure('internal-error', startedAt)
    }

    try {
      const recent = await this.#recents.upsert({
        canonicalPath,
        filename: probeResult.value.filename,
        durationSeconds: probeResult.value.durationSeconds,
        width: probeResult.value.width,
        height: probeResult.value.height
      })
      const imported: ImportedVideo = {
        ...probeResult.value,
        sessionId: session.sessionId,
        recentId: recent.id,
        previewUrl: session.previewUrl
      }
      this.#safeInfo(`media import succeeded durationMs=${String(this.#duration(startedAt))}`)
      return { ok: true, value: imported }
    } catch {
      try {
        this.#sessions.remove(session.sessionId)
      } catch {
        // Session revocation is best-effort; the import still fails closed.
      }
      return this.#finishFailure('internal-error', startedAt)
    }
  }

  async listRecent(): Promise<MediaResult<readonly RecentVideo[]>> {
    try {
      return { ok: true, value: await this.#recents.list() }
    } catch {
      return failure('internal-error')
    }
  }

  async openRecent(id: string): Promise<MediaResult<ImportedVideo>> {
    try {
      const recent = await this.#recents.find(id)
      return recent === null ? failure('missing-file') : await this.importPath(recent.canonicalPath)
    } catch {
      return failure('internal-error')
    }
  }

  async removeRecent(id: string): Promise<MediaResult<void>> {
    try {
      await this.#recents.remove(id)
      return { ok: true, value: undefined }
    } catch {
      return failure('internal-error')
    }
  }

  #finishFailure<T>(code: MediaErrorCode, startedAt: number): MediaResult<T> {
    this.#logFailure(code, startedAt)
    return failure(code)
  }

  #logFailure(code: MediaErrorCode, startedAt: number): void {
    try {
      this.#logger.error(
        `media import failed code=${code} durationMs=${String(this.#duration(startedAt))}`
      )
    } catch {
      // Diagnostics must never change a renderer-safe result.
    }
  }

  #duration(startedAt: number): number {
    return Math.max(0, Math.round(this.#safeNow() - startedAt))
  }

  #safeNow(): number {
    try {
      const value = this.#monotonicNow()
      return Number.isFinite(value) ? value : 0
    } catch {
      return 0
    }
  }

  #safeInfo(message: string): void {
    try {
      this.#logger.info(message)
    } catch {
      // Diagnostics must never change a successful import.
    }
  }
}
