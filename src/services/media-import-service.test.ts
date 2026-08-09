/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method */
import { constants } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import type { MediaResult, RecentVideo, VideoMetadata } from '../shared/media.js'
import type { MediaSessionDescriptor } from './media-session-registry.js'
import type { RecentVideoRecord, RecentVideoUpsert } from './recent-video-repository.js'
import {
  MediaImportService,
  type MediaImportLogger,
  type MediaImportServiceOptions
} from './media-import-service.js'

const metadata: VideoMetadata = {
  filename: 'clip.mp4',
  sizeBytes: 42,
  durationSeconds: 1,
  width: 16,
  height: 16,
  fps: 24,
  codec: 'h264',
  audioStreams: []
}

const recent: RecentVideoRecord = {
  id: '10000000-0000-4000-8000-000000000001',
  canonicalPath: '/canonical/clip.mp4',
  filename: 'clip.mp4',
  durationSeconds: 1,
  width: 16,
  height: 16,
  lastOpenedAt: '2026-08-09T00:00:00.000Z'
}

const createOptions = (
  overrides: Partial<MediaImportServiceOptions> = {}
): MediaImportServiceOptions & { readonly logger: MediaImportLogger } => ({
  realpath: vi.fn(async () => '/canonical/clip.mp4'),
  stat: vi.fn(async () => ({ isFile: () => true })),
  access: vi.fn(async () => undefined),
  probe: vi.fn(async (): Promise<MediaResult<VideoMetadata>> => ({ ok: true, value: metadata })),
  sessions: {
    create: vi.fn((): MediaSessionDescriptor => ({
      sessionId: '20000000-0000-4000-8000-000000000002',
      previewUrl: 'media://video/20000000-0000-4000-8000-000000000002'
    })),
    remove: vi.fn(() => true)
  },
  recents: {
    list: vi.fn(async (): Promise<readonly RecentVideo[]> => []),
    upsert: vi.fn(async (_input: RecentVideoUpsert) => {
      void _input
      return recent
    }),
    remove: vi.fn(async () => undefined),
    find: vi.fn(async (id: string) => (id === recent.id ? recent : null))
  },
  monotonicNow: vi.fn().mockReturnValueOnce(10).mockReturnValueOnce(15),
  logger: { info: vi.fn(), error: vi.fn() },
  ...overrides
})

describe('MediaImportService', () => {
  it('canonicalizes, validates, probes, creates a session, then updates recents', async () => {
    const options = createOptions()
    const service = new MediaImportService(options)

    const result = await service.importPath('/selected/link.mp4')

    expect(options.realpath).toHaveBeenCalledWith('/selected/link.mp4')
    expect(options.access).toHaveBeenCalledWith('/canonical/clip.mp4', constants.R_OK)
    expect(options.probe).toHaveBeenCalledWith('/canonical/clip.mp4')
    expect(options.sessions.create).toHaveBeenCalledWith('/canonical/clip.mp4')
    expect(options.recents.upsert).toHaveBeenCalledWith({
      canonicalPath: '/canonical/clip.mp4',
      filename: 'clip.mp4',
      durationSeconds: 1,
      width: 16,
      height: 16
    })
    expect(result).toEqual({
      ok: true,
      value: {
        ...metadata,
        sessionId: '20000000-0000-4000-8000-000000000002',
        recentId: recent.id,
        previewUrl: 'media://video/20000000-0000-4000-8000-000000000002'
      }
    })
  })

  it.each([
    ['ENOENT', 'missing-file'],
    ['ENOTDIR', 'missing-file'],
    ['EACCES', 'unreadable-file']
  ] as const)('maps %s without exposing filesystem details', async (code, expectedCode) => {
    const secret = '/private/secret/video.mp4'
    const options = createOptions({
      realpath: vi.fn(async () => {
        throw Object.assign(new Error(secret), { code })
      })
    })

    const result = await new MediaImportService(options).importPath(secret)
    const rendered = JSON.stringify(result)

    expect(result).toMatchObject({ ok: false, error: { code: expectedCode } })
    expect(rendered).not.toContain(secret)
    expect(JSON.stringify(vi.mocked(options.logger.error).mock.calls)).not.toContain(secret)
  })

  it('rejects non-files before probing', async () => {
    const options = createOptions({ stat: vi.fn(async () => ({ isFile: () => false })) })

    const result = await new MediaImportService(options).importPath('/directory')

    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported-file' } })
    expect(options.probe).not.toHaveBeenCalled()
  })

  it('does not create sessions or recents when probing fails', async () => {
    const options = createOptions({
      probe: vi.fn(async (): Promise<MediaResult<VideoMetadata>> => ({
        ok: false,
        error: { code: 'malformed-metadata', message: 'Video metadata is invalid.' }
      }))
    })

    const result = await new MediaImportService(options).importPath('/video')

    expect(result).toMatchObject({ ok: false, error: { code: 'malformed-metadata' } })
    expect(options.sessions.create).not.toHaveBeenCalled()
    expect(options.recents.upsert).not.toHaveBeenCalled()
  })

  it('reconstructs probe failures from allowlisted codes with a local message', async () => {
    const options = createOptions({
      probe: vi.fn(async (): Promise<MediaResult<VideoMetadata>> => ({
        ok: false,
        error: { code: 'probe-failed', message: '/private/video.mp4 failed' }
      }))
    })

    const result = await new MediaImportService(options).importPath('/selected/video.mp4')

    expect(result).toEqual({
      ok: false,
      error: { code: 'probe-failed', message: 'Video inspection failed.' }
    })
  })

  it('rebuilds rejected probe dependencies as internal errors', async () => {
    const secret = '/private/probe-output'
    const options = createOptions({
      probe: vi.fn(async () => {
        throw new Error(secret)
      })
    })

    const result = await new MediaImportService(options).importPath('/video')

    expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
    expect(JSON.stringify(result)).not.toContain(secret)
    expect(options.sessions.create).not.toHaveBeenCalled()
  })

  it('revokes a created session when recent persistence fails', async () => {
    const options = createOptions({
      recents: {
        list: vi.fn(async () => []),
        upsert: vi.fn(async () => {
          throw new Error('/private/recents.json')
        }),
        remove: vi.fn(async () => undefined),
        find: vi.fn(async () => null)
      }
    })

    const result = await new MediaImportService(options).importPath('/video')

    expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
    expect(options.sessions.remove).toHaveBeenCalledWith('20000000-0000-4000-8000-000000000002')
  })

  it('contains logger and clock exceptions without rejecting or leaking', async () => {
    const options = createOptions({
      monotonicNow: vi.fn(() => {
        throw new Error('/private/clock')
      }),
      logger: {
        info: vi.fn(() => {
          throw new Error('/private/log')
        }),
        error: vi.fn(() => {
          throw new Error('/private/log')
        })
      }
    })

    const result = await new MediaImportService(options).importPath('/video')

    expect(result.ok).toBe(true)
  })

  it('reopens only an existing recent identifier through canonical revalidation', async () => {
    const options = createOptions()
    const service = new MediaImportService(options)

    const missing = await service.openRecent('30000000-0000-4000-8000-000000000003')
    const opened = await service.openRecent(recent.id)

    expect(missing).toMatchObject({ ok: false, error: { code: 'missing-file' } })
    expect(opened.ok).toBe(true)
    expect(options.realpath).toHaveBeenLastCalledWith(recent.canonicalPath)
  })

  it('delegates path-free recent listing and removal', async () => {
    const entries: readonly RecentVideo[] = [
      {
        id: recent.id,
        filename: recent.filename,
        durationSeconds: 1,
        width: 16,
        height: 16,
        available: true,
        lastOpenedAt: recent.lastOpenedAt
      }
    ]
    const options = createOptions({
      recents: {
        list: vi.fn(async () => entries),
        upsert: vi.fn(async () => recent),
        remove: vi.fn(async () => undefined),
        find: vi.fn(async () => recent)
      }
    })
    const service = new MediaImportService(options)

    await expect(service.listRecent()).resolves.toEqual({ ok: true, value: entries })
    await expect(service.removeRecent(recent.id)).resolves.toEqual({ ok: true, value: undefined })
  })
})
