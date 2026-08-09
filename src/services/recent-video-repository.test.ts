import {
  access,
  link,
  open,
  readFile,
  readdir,
  rename,
  rm,
  unlink,
  writeFile
} from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  createRecentVideoRepository,
  type RecentVideoFileSystem,
  type RecentVideoRecord
} from './recent-video-repository.js'

const UUIDS = [
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-8000-000000000006',
  '00000000-0000-4000-8000-000000000007',
  '00000000-0000-4000-8000-000000000008',
  '00000000-0000-4000-8000-000000000009',
  '00000000-0000-4000-8000-00000000000a',
  '00000000-0000-4000-8000-00000000000b',
  '00000000-0000-4000-8000-00000000000c',
  '00000000-0000-4000-8000-00000000000d',
  '00000000-0000-4000-8000-00000000000e'
] as const
const LETTER_UUID = '2c05ac72-65d8-4c24-b95b-3a260ce32e7d'

const nodeFileSystem: RecentVideoFileSystem = {
  readFile,
  access,
  open,
  link,
  rename,
  unlink
}

const metadataFor = (canonicalPath: string, filename = basename(canonicalPath)) => ({
  canonicalPath,
  filename,
  durationSeconds: 12.5,
  width: 1920,
  height: 1080
})

const errorWithCode = (code: string, message: string): Error =>
  Object.assign(new Error(message), { code })

describe('RecentVideoRepository', () => {
  let directory: string
  let recentsPath: string
  let nextUuid: number
  let now: Date

  beforeEach(async () => {
    const { mkdtemp } = await import('node:fs/promises')
    directory = await mkdtemp(join(tmpdir(), 'video-editor-recents-'))
    recentsPath = join(directory, 'recent-videos.json')
    nextUuid = 0
    now = new Date('2026-08-09T12:00:00.000Z')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  const createRepository = (fileSystem: RecentVideoFileSystem = nodeFileSystem) =>
    createRecentVideoRepository({
      filePath: recentsPath,
      fileSystem,
      now: () => now,
      randomUUID: () => UUIDS[nextUuid++] ?? crypto.randomUUID()
    })

  const createMediaFile = async (name: string): Promise<string> => {
    const path = join(directory, name)
    await writeFile(path, 'media')
    return path
  }

  it('returns an empty list when the history file is absent', async () => {
    const repository = createRepository()

    await expect(repository.list()).resolves.toEqual([])
  })

  it('loads a valid version 1 history document', async () => {
    const canonicalPath = await createMediaFile('loaded.mp4')
    const record: RecentVideoRecord = {
      id: UUIDS[0],
      ...metadataFor(canonicalPath, 'loaded.mp4'),
      lastOpenedAt: '2026-08-08T10:00:00.000Z'
    }
    await writeFile(recentsPath, JSON.stringify({ version: 1, entries: [record] }))

    await expect(createRepository().list()).resolves.toEqual([
      {
        id: record.id,
        filename: record.filename,
        durationSeconds: record.durationSeconds,
        width: record.width,
        height: record.height,
        available: true,
        lastOpenedAt: record.lastOpenedAt
      }
    ])
  })

  it('retains the stable ID and moves a duplicate canonical path to the front', async () => {
    const firstPath = await createMediaFile('first.mp4')
    const secondPath = await createMediaFile('second.mp4')
    const repository = createRepository()
    const first = await repository.upsert(metadataFor(firstPath, 'first.mp4'))
    await repository.upsert(metadataFor(secondPath, 'second.mp4'))
    now = new Date('2026-08-09T13:00:00.000Z')

    const duplicate = await repository.upsert(metadataFor(firstPath, 'renamed.mp4'))

    expect(duplicate.id).toBe(first.id)
    expect(duplicate.lastOpenedAt).toBe('2026-08-09T13:00:00.000Z')
    await expect(repository.list()).resolves.toMatchObject([
      { id: first.id, filename: 'renamed.mp4' },
      { filename: 'second.mp4' }
    ])
  })

  it('retries a colliding generated recent ID and persists a unique lowercase v4 ID', async () => {
    const existingPath = await createMediaFile('existing.mp4')
    const newPath = await createMediaFile('new.mp4')
    const existing: RecentVideoRecord = {
      id: UUIDS[0],
      ...metadataFor(existingPath, 'existing.mp4'),
      lastOpenedAt: '2026-08-08T10:00:00.000Z'
    }
    await writeFile(recentsPath, JSON.stringify({ version: 1, entries: [existing] }))
    const generatedIds = [UUIDS[0], UUIDS[1], UUIDS[2]]
    const repository = createRecentVideoRepository({
      filePath: recentsPath,
      fileSystem: nodeFileSystem,
      now: () => now,
      randomUUID: () => generatedIds.shift() ?? UUIDS[3]
    })

    const created = await repository.upsert(metadataFor(newPath, 'new.mp4'))

    expect(created.id).toBe(UUIDS[1])
    expect(created.id).toMatch(/^[0-9a-f-]+$/u)
    await expect(repository.list()).resolves.toMatchObject([{ id: UUIDS[1] }, { id: UUIDS[0] }])
  })

  it('fails path-free after bounded recent ID collision retries and recovers its queue', async () => {
    const existingPath = await createMediaFile('existing-secret.mp4')
    const newPath = await createMediaFile('new-secret.mp4')
    const existing: RecentVideoRecord = {
      id: UUIDS[0],
      ...metadataFor(existingPath),
      lastOpenedAt: '2026-08-08T10:00:00.000Z'
    }
    await writeFile(recentsPath, JSON.stringify({ version: 1, entries: [existing] }))
    let attempts = 0
    const repository = createRecentVideoRepository({
      filePath: recentsPath,
      fileSystem: nodeFileSystem,
      now: () => now,
      randomUUID: () => {
        attempts += 1
        return UUIDS[0]
      }
    })

    const failure = await repository.upsert(metadataFor(newPath)).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(Error)
    expect(String(failure)).toContain('recent video identifier could not be generated')
    expect(String(failure)).not.toContain(existingPath)
    expect(String(failure)).not.toContain(newPath)
    expect(attempts).toBeGreaterThan(1)
    expect(attempts).toBeLessThanOrEqual(32)
    await expect(repository.remove('unknown-id')).resolves.toBeUndefined()
    await expect(repository.list()).resolves.toHaveLength(1)
  })

  it.each([
    ['uppercase', LETTER_UUID.toUpperCase()],
    ['version 1', '00000000-0000-1000-8000-000000000001'],
    ['invalid variant', '00000000-0000-4000-7000-000000000001']
  ])('rejects a generated %s recent ID without exposing its path', async (_, generatedId) => {
    const canonicalPath = await createMediaFile('generated-id-secret.mp4')
    const repository = createRecentVideoRepository({
      filePath: recentsPath,
      fileSystem: nodeFileSystem,
      now: () => now,
      randomUUID: () => generatedId
    })

    const failure = await repository
      .upsert(metadataFor(canonicalPath))
      .catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(Error)
    expect(String(failure)).not.toContain(canonicalPath)
  })

  it('caps history at the ten most recently upserted videos', async () => {
    const repository = createRepository()

    for (let index = 0; index < 12; index += 1) {
      const canonicalPath = await createMediaFile(`video-${String(index)}.mp4`)
      now = new Date(Date.UTC(2026, 7, 9, 12, index))
      await repository.upsert(metadataFor(canonicalPath, `video-${String(index)}.mp4`))
    }

    const recents = await repository.list()
    expect(recents).toHaveLength(10)
    expect(recents.map(({ filename }) => filename)).toEqual(
      Array.from({ length: 10 }, (_, index) => `video-${String(11 - index)}.mp4`)
    )
  })

  it('removes an entry idempotently', async () => {
    const canonicalPath = await createMediaFile('remove.mp4')
    const repository = createRepository()
    const record = await repository.upsert(metadataFor(canonicalPath))

    await repository.remove(record.id)
    await repository.remove(record.id)

    await expect(repository.list()).resolves.toEqual([])
  })

  it('reports missing files unavailable once and persists their pruning', async () => {
    const availablePath = await createMediaFile('available.mp4')
    const missingPath = join(directory, 'missing.mp4')
    const repository = createRepository()
    await repository.upsert(metadataFor(missingPath, 'missing.mp4'))
    await repository.upsert(metadataFor(availablePath, 'available.mp4'))

    await expect(repository.list()).resolves.toMatchObject([
      { filename: 'available.mp4', available: true },
      { filename: 'missing.mp4', available: false }
    ])
    await expect(repository.list()).resolves.toMatchObject([
      { filename: 'available.mp4', available: true }
    ])
    const persisted = await readFile(recentsPath, 'utf8')
    expect(persisted).toContain(`"canonicalPath": "${availablePath}"`)
    expect(persisted).not.toContain(missingPath)
  })

  it.each(['EACCES', 'EPERM', 'EBUSY', 'EIO'])(
    'retains a record after a path-secret %s access failure while returning it unavailable',
    async (code) => {
      const canonicalPath = await createMediaFile('private-name.mp4')
      const repository = createRepository({
        ...nodeFileSystem,
        access: (path) =>
          path === canonicalPath
            ? Promise.reject(errorWithCode(code, `cannot access ${path}`))
            : access(path)
      })
      await repository.upsert(metadataFor(canonicalPath, 'display.mp4'))

      await expect(repository.list()).resolves.toMatchObject([
        { filename: 'display.mp4', available: false }
      ])
      await expect(repository.list()).resolves.toMatchObject([
        { filename: 'display.mp4', available: false }
      ])
      await expect(readFile(recentsPath, 'utf8')).resolves.toContain(canonicalPath)
    }
  )

  it.each(['ENOENT', 'ENOTDIR'])('prunes a record after an %s access failure', async (code) => {
    const canonicalPath = await createMediaFile('missing-parent.mp4')
    const repository = createRepository({
      ...nodeFileSystem,
      access: (path) =>
        path === canonicalPath
          ? Promise.reject(errorWithCode(code, `missing ${path}`))
          : access(path)
    })
    await repository.upsert(metadataFor(canonicalPath))

    await expect(repository.list()).resolves.toMatchObject([{ available: false }])
    await expect(repository.list()).resolves.toEqual([])
  })

  it('writes through a unique same-directory temporary file, syncs, closes, and renames', async () => {
    const canonicalPath = await createMediaFile('atomic.mp4')
    const events: string[] = []
    const fileSystem: RecentVideoFileSystem = {
      ...nodeFileSystem,
      open: async (path, flags, mode) => {
        events.push(`open:${path}:${flags}:${String(mode)}`)
        const handle = await open(path, flags, mode)
        return {
          writeFile: (data) => handle.writeFile(data),
          sync: async () => {
            events.push('sync')
            await handle.sync()
          },
          close: async () => {
            events.push('close')
            await handle.close()
          }
        }
      },
      rename: async (from, to) => {
        events.push(`rename:${from}:${to}`)
        await rename(from, to)
      }
    }

    await createRepository(fileSystem).upsert(metadataFor(canonicalPath))

    expect(events[0]).toMatch(
      new RegExp(`^open:${recentsPath.replaceAll('.', '\\.')}\\.tmp-[^:]+:wx:384$`)
    )
    expect(events.slice(1, 3)).toEqual(['sync', 'close'])
    expect(events[3]).toMatch(
      new RegExp(`^rename:${recentsPath.replaceAll('.', '\\.')}\\.tmp-[^:]+:${recentsPath}$`)
    )
    await expect(readdir(directory)).resolves.not.toEqual(
      expect.arrayContaining([expect.stringContaining('.tmp-')])
    )
  })

  it('closes and removes a temporary file when an atomic write fails', async () => {
    const canonicalPath = await createMediaFile('failed-write.mp4')
    let closed = false
    const fileSystem: RecentVideoFileSystem = {
      ...nodeFileSystem,
      open: async (path, flags, mode) => {
        const handle = await open(path, flags, mode)
        return {
          writeFile: (data) => handle.writeFile(data),
          sync: () => Promise.reject(new Error('simulated sync failure')),
          close: async () => {
            closed = true
            await handle.close()
          }
        }
      }
    }

    await expect(createRepository(fileSystem).upsert(metadataFor(canonicalPath))).rejects.toThrow(
      'recent video history could not be written'
    )

    expect(closed).toBe(true)
    await expect(readdir(directory)).resolves.not.toEqual(
      expect.arrayContaining([expect.stringContaining('.tmp-')])
    )
  })

  it.each(['open', 'write', 'close', 'rename'] as const)(
    'cleans up after a path-secret %s failure without replacing the prior document',
    async (failurePoint) => {
      const originalPath = await createMediaFile('original-private.mp4')
      const replacementPath = await createMediaFile('replacement-private.mp4')
      const seedRepository = createRepository()
      await seedRepository.upsert(metadataFor(originalPath, 'original.mp4'))
      const originalDocument = await readFile(recentsPath, 'utf8')
      const fileSystem: RecentVideoFileSystem = {
        ...nodeFileSystem,
        open: async (path, flags, mode) => {
          if (failurePoint === 'open') {
            throw new Error(`open failed for ${path}`)
          }
          const handle = await open(path, flags, mode)
          let closeCalls = 0
          return {
            writeFile: (data) =>
              failurePoint === 'write'
                ? Promise.reject(new Error(`write failed for ${path}`))
                : handle.writeFile(data),
            sync: () => handle.sync(),
            close: async () => {
              closeCalls += 1
              if (closeCalls === 1) {
                await handle.close()
                if (failurePoint === 'close') {
                  throw new Error(`close failed for ${path}`)
                }
              }
            }
          }
        },
        rename: (from, to) =>
          failurePoint === 'rename'
            ? Promise.reject(new Error(`rename failed from ${from} to ${to}`))
            : rename(from, to)
      }
      const repository = createRecentVideoRepository({
        filePath: recentsPath,
        fileSystem,
        now: () => now,
        randomUUID: () => UUIDS[nextUuid++] ?? crypto.randomUUID()
      })

      const failure = await repository
        .upsert(metadataFor(replacementPath))
        .catch((error: unknown) => error)

      expect(String(failure)).toBe('Error: recent video history could not be written')
      expect(String(failure)).not.toContain(originalPath)
      expect(String(failure)).not.toContain(replacementPath)
      await expect(readFile(recentsPath, 'utf8')).resolves.toBe(originalDocument)
      await expect(readdir(directory)).resolves.not.toEqual(
        expect.arrayContaining([expect.stringContaining('.tmp-')])
      )
    }
  )

  it('returns a path-free read failure and recovers the queue for a succeeding operation', async () => {
    let failRead = true
    const fileSystem: RecentVideoFileSystem = {
      ...nodeFileSystem,
      readFile: (path, encoding) => {
        if (failRead) {
          failRead = false
          return Promise.reject(new Error(`read failed for ${path}`))
        }
        return readFile(path, encoding)
      }
    }
    const repository = createRepository(fileSystem)

    const failure = await repository.list().catch((error: unknown) => error)

    expect(String(failure)).toBe('Error: recent video history could not be read')
    expect(String(failure)).not.toContain(recentsPath)
    await expect(repository.list()).resolves.toEqual([])
  })

  it.each([
    ['malformed JSON', '{not-json'],
    ['unsupported schema version', JSON.stringify({ version: 2, entries: [] })],
    ['unknown document keys', JSON.stringify({ version: 1, entries: [], rawMetadata: {} })]
  ])('quarantines %s and replaces it with an empty version 1 document', async (_, contents) => {
    await writeFile(recentsPath, contents)
    const repository = createRepository()

    await expect(repository.list()).resolves.toEqual([])

    const files = await readdir(directory)
    expect(files).toContain('recent-videos.json')
    expect(files).toContain(`recent-videos.json.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[0]}`)
    await expect(readFile(recentsPath, 'utf8')).resolves.toBe(
      `${JSON.stringify({ version: 1, entries: [] }, null, 2)}\n`
    )
  })

  it('creates distinct non-overwriting quarantine files when the clock is fixed', async () => {
    const repository = createRepository()
    await writeFile(recentsPath, 'first-corruption')
    await repository.list()
    await writeFile(recentsPath, 'second-corruption')

    await repository.list()

    await expect(
      readFile(`${recentsPath}.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[0]}`, 'utf8')
    ).resolves.toBe('first-corruption')
    await expect(
      readFile(`${recentsPath}.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[2]}`, 'utf8')
    ).resolves.toBe('second-corruption')
  })

  it('does not overwrite a colliding quarantine name', async () => {
    const collidingPath = `${recentsPath}.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[0]}`
    await writeFile(collidingPath, 'preserve-me')
    await writeFile(recentsPath, 'new-corruption')

    await createRepository().list()

    await expect(readFile(collidingPath, 'utf8')).resolves.toBe('preserve-me')
    await expect(
      readFile(`${recentsPath}.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[1]}`, 'utf8')
    ).resolves.toBe('new-corruption')
  })

  it('preserves corrupt input and returns a path-free quarantine failure', async () => {
    await writeFile(recentsPath, 'sensitive-corruption')
    const repository = createRepository({
      ...nodeFileSystem,
      link: (from, to) => Promise.reject(new Error(`link failed from ${from} to ${to}`))
    })

    const failure = await repository.list().catch((error: unknown) => error)

    expect(String(failure)).toBe('Error: recent video history could not be quarantined')
    expect(String(failure)).not.toContain(recentsPath)
    await expect(readFile(recentsPath, 'utf8')).resolves.toBe('sensitive-corruption')
  })

  it.each([
    [
      'duplicate IDs',
      (first: RecentVideoRecord, second: RecentVideoRecord) => [first, { ...second, id: first.id }]
    ],
    [
      'duplicate canonical paths',
      (first: RecentVideoRecord, second: RecentVideoRecord) => [
        first,
        { ...second, canonicalPath: first.canonicalPath }
      ]
    ],
    [
      'more than ten entries',
      (first: RecentVideoRecord, second: RecentVideoRecord) =>
        Array.from({ length: 11 }, (_, index) => ({
          ...(index === 0 ? first : second),
          id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          canonicalPath: `${second.canonicalPath}-${String(index)}`
        }))
    ],
    ['zero duration', (first: RecentVideoRecord) => [{ ...first, durationSeconds: 0 }]],
    ['negative width', (first: RecentVideoRecord) => [{ ...first, width: -1 }]],
    ['fractional height', (first: RecentVideoRecord) => [{ ...first, height: 1.5 }]],
    ['invalid date', (first: RecentVideoRecord) => [{ ...first, lastOpenedAt: 'yesterday' }]],
    [
      'relative canonical path',
      (first: RecentVideoRecord) => [{ ...first, canonicalPath: 'video.mp4' }]
    ],
    ['unsafe filename', (first: RecentVideoRecord) => [{ ...first, filename: '../video.mp4' }]],
    [
      'unknown record keys',
      (first: RecentVideoRecord) => [{ ...first, rawMetadata: { secret: true } }]
    ],
    ['uppercase ID', (first: RecentVideoRecord) => [{ ...first, id: LETTER_UUID.toUpperCase() }]],
    [
      'non-v4 ID',
      (first: RecentVideoRecord) => [{ ...first, id: '00000000-0000-1000-8000-000000000001' }]
    ]
  ])('quarantines a document containing %s', async (_, createEntries) => {
    const firstPath = await createMediaFile('validation-first.mp4')
    const secondPath = await createMediaFile('validation-second.mp4')
    const first: RecentVideoRecord = {
      id: UUIDS[0],
      ...metadataFor(firstPath),
      lastOpenedAt: '2026-08-08T10:00:00.000Z'
    }
    const second: RecentVideoRecord = {
      id: UUIDS[1],
      ...metadataFor(secondPath),
      lastOpenedAt: '2026-08-08T11:00:00.000Z'
    }
    await writeFile(
      recentsPath,
      JSON.stringify({ version: 1, entries: createEntries(first, second) })
    )

    await expect(createRepository().list()).resolves.toEqual([])
    await expect(readdir(directory)).resolves.toContain(
      `recent-videos.json.quarantine-2026-08-09T12-00-00-000Z-${UUIDS[0]}`
    )
  })

  it('rejects non-native paths before writing recent history', async () => {
    const repository = createRepository()

    await expect(repository.upsert(metadataFor('relative/video.mp4', 'video.mp4'))).rejects.toThrow(
      'invalid recent video metadata'
    )
  })

  it('serializes concurrent writes without lost updates or overlapping renames', async () => {
    let activeRenames = 0
    let maximumActiveRenames = 0
    const fileSystem: RecentVideoFileSystem = {
      ...nodeFileSystem,
      rename: async (from, to) => {
        activeRenames += 1
        maximumActiveRenames = Math.max(maximumActiveRenames, activeRenames)
        await new Promise((resolve) => setTimeout(resolve, 2))
        await rename(from, to)
        activeRenames -= 1
      }
    }
    const repository = createRepository(fileSystem)
    const paths = await Promise.all(
      Array.from({ length: 12 }, (_, index) => createMediaFile(`concurrent-${String(index)}.mp4`))
    )

    await Promise.all(
      paths.map((canonicalPath, index) =>
        repository.upsert(metadataFor(canonicalPath, `concurrent-${String(index)}.mp4`))
      )
    )

    expect(maximumActiveRenames).toBe(1)
    const persisted = await readFile(recentsPath, 'utf8')
    expect(persisted).toContain('"version": 1')
    expect(persisted.match(/"canonicalPath":/gu)).toHaveLength(10)
    await expect(repository.list()).resolves.toHaveLength(10)
  })

  it('serializes interleaved list, remove, failed write, and succeeding write operations', async () => {
    const firstPath = await createMediaFile('interleaved-first.mp4')
    const secondPath = await createMediaFile('interleaved-second.mp4')
    const failedPath = await createMediaFile('interleaved-failed.mp4')
    const succeedingPath = await createMediaFile('interleaved-succeeding.mp4')
    const seedRepository = createRepository()
    const first = await seedRepository.upsert(metadataFor(firstPath, 'first.mp4'))
    await seedRepository.upsert(metadataFor(secondPath, 'second.mp4'))
    let destinationRenames = 0
    const repository = createRepository({
      ...nodeFileSystem,
      rename: async (from, to) => {
        if (to === recentsPath) {
          destinationRenames += 1
          if (destinationRenames === 2) {
            throw new Error(`transient rename failure for ${to}`)
          }
        }
        await rename(from, to)
      }
    })

    const results = await Promise.allSettled([
      repository.list(),
      repository.remove(first.id),
      repository.upsert(metadataFor(failedPath, 'failed.mp4')),
      repository.upsert(metadataFor(succeedingPath, 'succeeding.mp4'))
    ])

    expect(results.map(({ status }) => status)).toEqual([
      'fulfilled',
      'fulfilled',
      'rejected',
      'fulfilled'
    ])
    const recents = await repository.list()
    expect(recents.map(({ filename }) => filename)).toEqual(['succeeding.mp4', 'second.mp4'])
    expect(await readdir(directory)).not.toEqual(
      expect.arrayContaining([expect.stringContaining('.tmp-')])
    )
  })
})
