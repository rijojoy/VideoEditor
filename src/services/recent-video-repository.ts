import { access, link, open, readFile, rename, unlink, type FileHandle } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'

import type { RecentVideo } from '../shared/media.js'
import { createCanonicalPathValidator, type CanonicalPathValidator } from './canonical-path.js'

const DOCUMENT_VERSION = 1
const MAX_RECENT_VIDEOS = 10
const UUID_GENERATION_ATTEMPTS = 8
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export interface RecentVideoRecord {
  readonly id: string
  readonly canonicalPath: string
  readonly filename: string
  readonly durationSeconds: number
  readonly width: number
  readonly height: number
  readonly lastOpenedAt: string
}

export type RecentVideoUpsert = Omit<RecentVideoRecord, 'id' | 'lastOpenedAt'>

interface RecentVideoDocumentV1 {
  readonly version: 1
  readonly entries: readonly RecentVideoRecord[]
}

export interface RecentVideoFileHandle {
  writeFile(data: string): Promise<unknown>
  sync(): Promise<void>
  close(): Promise<void>
}

export interface RecentVideoFileSystem {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  access(path: string): Promise<void>
  open(path: string, flags: 'wx', mode: number): Promise<RecentVideoFileHandle>
  link(existingPath: string, newPath: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  unlink(path: string): Promise<void>
}

export interface RecentVideoRepositoryOptions {
  readonly filePath: string
  readonly fileSystem?: RecentVideoFileSystem
  readonly now?: () => Date
  readonly randomUUID?: () => string
  readonly isCanonicalPath?: CanonicalPathValidator
}

const nodeFileSystem: RecentVideoFileSystem = {
  readFile,
  access,
  open: (path, flags, mode): Promise<FileHandle> => open(path, flags, mode),
  link,
  rename,
  unlink
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFinitePositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const isSafePositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

const isIsoDate = (value: unknown): value is string => {
  if (typeof value !== 'string') {
    return false
  }

  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value
}

const hasExactKeys = (
  value: Readonly<Record<string, unknown>>,
  keys: readonly string[]
): boolean => {
  const actual = Object.keys(value)
  return actual.length === keys.length && keys.every((key) => actual.includes(key))
}

const isSafeCanonicalEntry = (
  canonicalPath: unknown,
  filename: unknown,
  isCanonicalPath: CanonicalPathValidator
): boolean =>
  typeof canonicalPath === 'string' &&
  isCanonicalPath(canonicalPath) &&
  typeof filename === 'string' &&
  filename.length > 0 &&
  !filename.includes('/') &&
  !filename.includes('\\') &&
  !filename.includes('\0') &&
  basename(filename) === filename

const isRecentVideoRecord = (
  value: unknown,
  isCanonicalPath: CanonicalPathValidator
): value is RecentVideoRecord =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id',
    'canonicalPath',
    'filename',
    'durationSeconds',
    'width',
    'height',
    'lastOpenedAt'
  ]) &&
  typeof value.id === 'string' &&
  UUID_V4_PATTERN.test(value.id) &&
  isSafeCanonicalEntry(value.canonicalPath, value.filename, isCanonicalPath) &&
  isFinitePositiveNumber(value.durationSeconds) &&
  isSafePositiveInteger(value.width) &&
  isSafePositiveInteger(value.height) &&
  isIsoDate(value.lastOpenedAt)

const parseDocument = (
  text: string,
  isCanonicalPath: CanonicalPathValidator
): RecentVideoDocumentV1 | null => {
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return null
  }

  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['version', 'entries']) ||
    value.version !== DOCUMENT_VERSION ||
    !Array.isArray(value.entries) ||
    value.entries.length > MAX_RECENT_VIDEOS ||
    !value.entries.every((entry) => isRecentVideoRecord(entry, isCanonicalPath))
  ) {
    return null
  }

  const canonicalPaths = new Set(value.entries.map(({ canonicalPath }) => canonicalPath))
  const ids = new Set(value.entries.map(({ id }) => id))
  if (canonicalPaths.size !== value.entries.length || ids.size !== value.entries.length) {
    return null
  }

  return { version: DOCUMENT_VERSION, entries: value.entries }
}

const hasErrorCode = (error: unknown, codes: readonly string[]): boolean =>
  isRecord(error) && typeof error.code === 'string' && codes.includes(error.code)

const isMissingFileError = (error: unknown): boolean => hasErrorCode(error, ['ENOENT', 'ENOTDIR'])

const isExistingFileError = (error: unknown): boolean => hasErrorCode(error, ['EEXIST'])

const toRecentVideo = (record: RecentVideoRecord, available: boolean): RecentVideo => ({
  id: record.id,
  filename: record.filename,
  durationSeconds: record.durationSeconds,
  width: record.width,
  height: record.height,
  available,
  lastOpenedAt: record.lastOpenedAt
})

const quarantineTimestamp = (date: Date): string => date.toISOString().replaceAll(/[:.]/gu, '-')

export class RecentVideoRepository {
  readonly #filePath: string
  readonly #fileSystem: RecentVideoFileSystem
  readonly #now: () => Date
  readonly #randomUUID: () => string
  readonly #isCanonicalPath: CanonicalPathValidator
  #queue: Promise<void> = Promise.resolve()

  constructor({
    filePath,
    fileSystem = nodeFileSystem,
    now = () => new Date(),
    randomUUID: generateUuid = randomUUID,
    isCanonicalPath = createCanonicalPathValidator(process.platform)
  }: RecentVideoRepositoryOptions) {
    this.#filePath = filePath
    this.#fileSystem = fileSystem
    this.#now = now
    this.#randomUUID = generateUuid
    this.#isCanonicalPath = isCanonicalPath
  }

  list(): Promise<readonly RecentVideo[]> {
    return this.#serialize(async () => {
      const entries = await this.#load()
      const availability = await Promise.all(
        entries.map(async (entry) => {
          try {
            await this.#fileSystem.access(entry.canonicalPath)
            return { available: true, prune: false }
          } catch (error) {
            return { available: false, prune: isMissingFileError(error) }
          }
        })
      )
      const retainedEntries = entries.filter((_, index) => availability[index]?.prune !== true)

      if (retainedEntries.length !== entries.length) {
        await this.#write(retainedEntries)
      }

      return entries.map((entry, index) =>
        toRecentVideo(entry, availability[index]?.available === true)
      )
    })
  }

  upsert(input: RecentVideoUpsert): Promise<RecentVideoRecord> {
    return this.#serialize(async () => {
      if (
        !isSafeCanonicalEntry(input.canonicalPath, input.filename, this.#isCanonicalPath) ||
        !isFinitePositiveNumber(input.durationSeconds) ||
        !Number.isSafeInteger(input.width) ||
        input.width <= 0 ||
        !Number.isSafeInteger(input.height) ||
        input.height <= 0
      ) {
        throw new Error('invalid recent video metadata')
      }

      const entries = await this.#load()
      const existing = entries.find(({ canonicalPath }) => canonicalPath === input.canonicalPath)
      const record: RecentVideoRecord = {
        id: existing?.id ?? this.#createUniqueRecentId(entries),
        ...input,
        lastOpenedAt: this.#now().toISOString()
      }
      const updated = [
        record,
        ...entries.filter(({ canonicalPath }) => canonicalPath !== input.canonicalPath)
      ].slice(0, MAX_RECENT_VIDEOS)

      await this.#write(updated)
      return record
    })
  }

  find(id: string): Promise<RecentVideoRecord | null> {
    return this.#serialize(async () => {
      const entries = await this.#load()
      return entries.find((entry) => entry.id === id) ?? null
    })
  }

  remove(id: string): Promise<void> {
    return this.#serialize(async () => {
      const entries = await this.#load()
      const updated = entries.filter((entry) => entry.id !== id)

      if (updated.length !== entries.length) {
        await this.#write(updated)
      }
    })
  }

  #serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation, operation)
    this.#queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async #load(): Promise<readonly RecentVideoRecord[]> {
    let text: string

    try {
      text = await this.#fileSystem.readFile(this.#filePath, 'utf8')
    } catch (error) {
      if (isMissingFileError(error)) {
        return []
      }
      // Do not retain path-bearing filesystem errors in a service exposed to IPC callers.
      // eslint-disable-next-line preserve-caught-error
      throw new Error('recent video history could not be read')
    }

    const document = parseDocument(text, this.#isCanonicalPath)
    if (document !== null) {
      return document.entries
    }

    try {
      await this.#quarantine()
      await this.#write([])
    } catch {
      throw new Error('recent video history could not be quarantined')
    }
    return []
  }

  async #write(entries: readonly RecentVideoRecord[]): Promise<void> {
    let temporaryPath = ''
    const contents = `${JSON.stringify({ version: DOCUMENT_VERSION, entries }, null, 2)}\n`
    let handle: RecentVideoFileHandle | undefined

    try {
      temporaryPath = `${this.#filePath}.tmp-${this.#nextUuid()}`
      handle = await this.#fileSystem.open(temporaryPath, 'wx', 0o600)
      await handle.writeFile(contents)
      await handle.sync()
      await handle.close()
      handle = undefined
      await this.#fileSystem.rename(temporaryPath, this.#filePath)
    } catch {
      if (handle !== undefined) {
        try {
          await handle.close()
        } catch {
          // Preserve the original atomic-write failure.
        }
      }
      if (temporaryPath.length > 0) {
        try {
          await this.#fileSystem.unlink(temporaryPath)
        } catch {
          // The temporary file may not have been created or may already be gone.
        }
      }
      throw new Error('recent video history could not be written')
    }
  }

  async #quarantine(): Promise<void> {
    const prefix = `${this.#filePath}.quarantine-${quarantineTimestamp(this.#now())}`

    for (let attempt = 0; attempt < UUID_GENERATION_ATTEMPTS; attempt += 1) {
      const quarantinePath = `${prefix}-${this.#nextUuid()}`
      try {
        await this.#fileSystem.link(this.#filePath, quarantinePath)
        await this.#fileSystem.unlink(this.#filePath)
        return
      } catch (error) {
        if (isExistingFileError(error)) {
          continue
        }
        // Do not retain path-bearing filesystem errors in a service exposed to IPC callers.
        // eslint-disable-next-line preserve-caught-error
        throw new Error('quarantine failed')
      }
    }

    throw new Error('quarantine name could not be generated')
  }

  #createUniqueRecentId(entries: readonly RecentVideoRecord[]): string {
    const existingIds = new Set(entries.map(({ id }) => id))

    for (let attempt = 0; attempt < UUID_GENERATION_ATTEMPTS; attempt += 1) {
      const id = this.#randomUUID()
      if (UUID_V4_PATTERN.test(id) && !existingIds.has(id)) {
        return id
      }
    }

    throw new Error('recent video identifier could not be generated')
  }

  #nextUuid(): string {
    const id = this.#randomUUID()
    if (!UUID_V4_PATTERN.test(id)) {
      throw new Error('UUID generator returned an invalid identifier')
    }
    return id
  }
}

export const createRecentVideoRepository = (
  options: RecentVideoRepositoryOptions
): RecentVideoRepository => new RecentVideoRepository(options)
