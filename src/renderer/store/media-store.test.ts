import type { DesktopApi } from '@shared/app'
import type { ImportedVideo, MediaResult, RecentVideo } from '@shared/media'
import { describe, expect, it, vi } from 'vitest'

import { createMediaStore } from './media-store'

const firstVideo: ImportedVideo = {
  sessionId: '00000000-0000-4000-8000-000000000001',
  recentId: '00000000-0000-4000-8000-000000000011',
  previewUrl: 'media://video/00000000-0000-4000-8000-000000000001',
  filename: 'first.mp4',
  sizeBytes: 1024,
  durationSeconds: 12,
  width: 1920,
  height: 1080,
  fps: 29.97,
  codec: 'h264',
  audioStreams: []
}

const secondVideo: ImportedVideo = {
  ...firstVideo,
  sessionId: '00000000-0000-4000-8000-000000000002',
  recentId: '00000000-0000-4000-8000-000000000012',
  previewUrl: 'media://video/00000000-0000-4000-8000-000000000002',
  filename: 'second.webm'
}

const recent: RecentVideo = {
  id: firstVideo.recentId,
  filename: firstVideo.filename,
  durationSeconds: firstVideo.durationSeconds,
  width: firstVideo.width,
  height: firstVideo.height,
  available: true,
  lastOpenedAt: '2026-08-09T12:00:00.000Z'
}

const success = <T>(value: T): MediaResult<T> => ({ ok: true, value })
const failure = (
  code: 'cancelled' | 'missing-file' | 'probe-failed',
  message = '/Users/private/video.mp4 failed'
): MediaResult<never> => ({ ok: false, error: { code, message } })

const createDependencies = (overrides: Partial<DesktopApi> = {}): DesktopApi => ({
  getAppInfo: vi.fn(),
  browseVideo: vi.fn().mockResolvedValue(success(firstVideo)),
  importDroppedFile: vi.fn().mockResolvedValue(success(firstVideo)),
  listRecentVideos: vi.fn().mockResolvedValue(success([recent])),
  openRecentVideo: vi.fn().mockResolvedValue(success(firstVideo)),
  removeRecentVideo: vi.fn().mockResolvedValue(success(undefined)),
  ...overrides
})

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle
    reject = fail
  })
  return { promise, reject, resolve }
}

const expectInternalError = (store: ReturnType<typeof createMediaStore>) => {
  expect(store.getState().error).toEqual({
    code: 'internal-error',
    message: 'Video import could not be completed.'
  })
}

describe('createMediaStore', () => {
  it('starts idle with no selected video, recents, or error', () => {
    const store = createMediaStore(createDependencies())

    expect(store.getState()).toMatchObject({
      status: 'idle',
      requestId: 0,
      recentGeneration: 0,
      selectedVideo: null,
      recents: [],
      error: null
    })
  })

  it('moves browse through selecting, probing, and ready', async () => {
    const pending = deferred<MediaResult<ImportedVideo>>()
    const store = createMediaStore(
      createDependencies({ browseVideo: vi.fn().mockReturnValue(pending.promise) })
    )

    const importing = store.getState().browse()
    expect(store.getState()).toMatchObject({ status: 'selecting', requestId: 1 })

    await Promise.resolve()
    expect(store.getState().status).toBe('probing')

    pending.resolve(success(firstVideo))
    await importing

    expect(store.getState()).toMatchObject({
      status: 'ready',
      selectedVideo: firstVideo,
      error: null
    })
  })

  it('treats browse cancellation as idle without an error', async () => {
    const store = createMediaStore(
      createDependencies({ browseVideo: vi.fn().mockResolvedValue(failure('cancelled')) })
    )

    await store.getState().browse()

    expect(store.getState()).toMatchObject({ status: 'idle', selectedVideo: null, error: null })
  })

  it('uses renderer-owned path-free messages for failures', async () => {
    const store = createMediaStore(
      createDependencies({ importDroppedFile: vi.fn().mockResolvedValue(failure('probe-failed')) })
    )

    await store.getState().importDroppedFile(new File(['video'], 'video.mp4'))

    expect(store.getState()).toMatchObject({
      status: 'failed',
      error: {
        code: 'probe-failed',
        message: 'Video inspection failed. Try another video.'
      }
    })
    expect(store.getState().error?.message).not.toContain('/Users/')

    store.getState().clearError()
    expect(store.getState()).toMatchObject({ status: 'idle', error: null })
  })

  it('loads recents and removes an entry after main confirms removal', async () => {
    const removeRecentVideo = vi.fn().mockResolvedValue(success(undefined))
    const dependencies = createDependencies({ removeRecentVideo })
    const store = createMediaStore(dependencies)

    await store.getState().loadRecent()
    expect(store.getState().recents).toEqual([recent])

    await store.getState().removeRecent(recent.id)
    expect(removeRecentVideo).toHaveBeenCalledWith(recent.id)
    expect(store.getState().recents).toEqual([])
  })

  it('opens a recent video through the shared ready transition', async () => {
    const openRecentVideo = vi.fn().mockResolvedValue(success(firstVideo))
    const dependencies = createDependencies({ openRecentVideo })
    const store = createMediaStore(dependencies)

    await store.getState().openRecent(recent.id)

    expect(openRecentVideo).toHaveBeenCalledWith(recent.id)
    expect(store.getState()).toMatchObject({ status: 'ready', selectedVideo: firstVideo })
  })

  it('refreshes recents after successful browse, drop, and recent imports', async () => {
    const updatedRecent = { ...recent, filename: 'updated.mp4' }
    const listRecentVideos = vi.fn().mockResolvedValue(success([updatedRecent]))
    const store = createMediaStore(createDependencies({ listRecentVideos }))

    await store.getState().browse()
    await store.getState().importDroppedFile(new File(['video'], 'video.mp4'))
    await store.getState().openRecent(recent.id)

    expect(listRecentVideos).toHaveBeenCalledTimes(3)
    expect(store.getState().recents).toEqual([updatedRecent])
  })

  it('ignores a stale browse success after a newer drop succeeds', async () => {
    const slow = deferred<MediaResult<ImportedVideo>>()
    const store = createMediaStore(
      createDependencies({
        browseVideo: vi.fn().mockReturnValue(slow.promise),
        importDroppedFile: vi.fn().mockResolvedValue(success(secondVideo))
      })
    )

    const firstImport = store.getState().browse()
    await store
      .getState()
      .importDroppedFile(new File(['second'], 'second.webm', { type: 'video/webm' }))
    slow.resolve(success(firstVideo))
    await firstImport

    expect(store.getState()).toMatchObject({
      requestId: 2,
      status: 'ready',
      selectedVideo: secondVideo
    })
  })

  it('ignores a stale drop cancellation after a newer recent succeeds', async () => {
    const slow = deferred<MediaResult<ImportedVideo>>()
    const store = createMediaStore(
      createDependencies({
        importDroppedFile: vi.fn().mockReturnValue(slow.promise),
        openRecentVideo: vi.fn().mockResolvedValue(success(secondVideo))
      })
    )

    const firstImport = store
      .getState()
      .importDroppedFile(new File(['first'], 'first.mp4', { type: 'video/mp4' }))
    await store.getState().openRecent(recent.id)
    slow.resolve(failure('cancelled'))
    await firstImport

    expect(store.getState()).toMatchObject({
      status: 'ready',
      selectedVideo: secondVideo,
      error: null
    })
  })

  it('ignores a stale recent failure after a newer browse succeeds', async () => {
    const slow = deferred<MediaResult<ImportedVideo>>()
    const store = createMediaStore(
      createDependencies({
        openRecentVideo: vi.fn().mockReturnValue(slow.promise),
        browseVideo: vi.fn().mockResolvedValue(success(secondVideo))
      })
    )

    const firstImport = store.getState().openRecent(recent.id)
    await store.getState().browse()
    slow.resolve(failure('probe-failed'))
    await firstImport

    expect(store.getState()).toMatchObject({
      status: 'ready',
      selectedVideo: secondVideo,
      error: null
    })
  })

  it('ignores a stale browse rejection after a newer recent succeeds', async () => {
    const slow = deferred<MediaResult<ImportedVideo>>()
    const store = createMediaStore(
      createDependencies({
        browseVideo: vi.fn().mockReturnValue(slow.promise),
        openRecentVideo: vi.fn().mockResolvedValue(success(secondVideo))
      })
    )

    const firstImport = store.getState().browse()
    await store.getState().openRecent(recent.id)
    slow.reject(new Error('/private/path leaked'))
    await firstImport

    expect(store.getState()).toMatchObject({
      status: 'ready',
      selectedVideo: secondVideo,
      error: null
    })
  })

  it.each([
    ['browse', { browseVideo: vi.fn().mockRejectedValue(new Error('/private/browse')) }],
    ['drop', { importDroppedFile: vi.fn().mockRejectedValue(new Error('/private/drop')) }],
    ['recent', { openRecentVideo: vi.fn().mockRejectedValue(new Error('/private/recent')) }]
  ] as const)(
    'maps a current %s bridge rejection to a safe internal error',
    async (source, override) => {
      const store = createMediaStore(createDependencies(override))

      if (source === 'browse') {
        await store.getState().browse()
      } else if (source === 'drop') {
        await store.getState().importDroppedFile(new File(['video'], 'video.mp4'))
      } else {
        await store.getState().openRecent(recent.id)
      }

      expect(store.getState().status).toBe('failed')
      expectInternalError(store)
    }
  )

  it('prevents an older recent load from replacing a newer load', async () => {
    const slow = deferred<MediaResult<readonly RecentVideo[]>>()
    const newest = [{ ...recent, filename: 'newest.mp4' }]
    const listRecentVideos = vi
      .fn<DesktopApi['listRecentVideos']>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(success(newest))
    const store = createMediaStore(createDependencies({ listRecentVideos }))

    const firstLoad = store.getState().loadRecent()
    await store.getState().loadRecent()
    slow.resolve(success([recent]))
    await firstLoad

    expect(store.getState().recents).toEqual(newest)
  })

  it('ignores a stale load rejection after a newer remove succeeds', async () => {
    const slow = deferred<MediaResult<readonly RecentVideo[]>>()
    const store = createMediaStore(
      createDependencies({ listRecentVideos: vi.fn().mockReturnValue(slow.promise) })
    )
    store.setState({ recents: [recent] })

    const loading = store.getState().loadRecent()
    await store.getState().removeRecent(recent.id)
    slow.reject(new Error('/private/load'))
    await loading

    expect(store.getState().recents).toEqual([])
    expect(store.getState().error).toBeNull()
  })

  it('ignores a stale remove success after a newer load completes', async () => {
    const slow = deferred<MediaResult<void>>()
    const newest = [{ ...recent, filename: 'still-present.mp4' }]
    const store = createMediaStore(
      createDependencies({
        removeRecentVideo: vi.fn().mockReturnValue(slow.promise),
        listRecentVideos: vi.fn().mockResolvedValue(success(newest))
      })
    )
    store.setState({ recents: [recent] })

    const removing = store.getState().removeRecent(recent.id)
    await store.getState().loadRecent()
    slow.resolve(success(undefined))
    await removing

    expect(store.getState().recents).toEqual(newest)
  })

  it('lets the newest import refresh win when an older refresh resolves last', async () => {
    const slowRefresh = deferred<MediaResult<readonly RecentVideo[]>>()
    const newest = [{ ...recent, filename: 'newest.mp4' }]
    const listRecentVideos = vi
      .fn<DesktopApi['listRecentVideos']>()
      .mockReturnValueOnce(slowRefresh.promise)
      .mockResolvedValueOnce(success(newest))
    const store = createMediaStore(createDependencies({ listRecentVideos }))

    const firstImport = store.getState().browse()
    await vi.waitFor(() => {
      expect(listRecentVideos).toHaveBeenCalledOnce()
    })
    await store.getState().openRecent(recent.id)
    slowRefresh.resolve(success([recent]))
    await firstImport

    expect(store.getState().recents).toEqual(newest)
  })

  it('ignores an older refresh rejection after a newer import refresh succeeds', async () => {
    const slowRefresh = deferred<MediaResult<readonly RecentVideo[]>>()
    const newest = [{ ...recent, filename: 'newest.mp4' }]
    const listRecentVideos = vi
      .fn<DesktopApi['listRecentVideos']>()
      .mockReturnValueOnce(slowRefresh.promise)
      .mockResolvedValueOnce(success(newest))
    const store = createMediaStore(createDependencies({ listRecentVideos }))

    const firstImport = store.getState().browse()
    await vi.waitFor(() => {
      expect(listRecentVideos).toHaveBeenCalledOnce()
    })
    await store.getState().openRecent(recent.id)
    slowRefresh.reject(new Error('/private/stale-refresh'))
    await firstImport

    expect(store.getState().recents).toEqual(newest)
    expect(store.getState().error).toBeNull()
  })

  it('ignores an older remove rejection after a newer load succeeds', async () => {
    const slowRemove = deferred<MediaResult<void>>()
    const newest = [{ ...recent, filename: 'still-present.mp4' }]
    const store = createMediaStore(
      createDependencies({
        removeRecentVideo: vi.fn().mockReturnValue(slowRemove.promise),
        listRecentVideos: vi.fn().mockResolvedValue(success(newest))
      })
    )

    const removing = store.getState().removeRecent(recent.id)
    await store.getState().loadRecent()
    slowRemove.reject(new Error('/private/stale-remove'))
    await removing

    expect(store.getState().recents).toEqual(newest)
    expect(store.getState().error).toBeNull()
  })

  it.each([
    ['load', 'listRecentVideos'],
    ['remove', 'removeRecentVideo']
  ] as const)('maps a current %s rejection to a safe internal error', async (action, method) => {
    const store = createMediaStore(
      createDependencies({ [method]: vi.fn().mockRejectedValue(new Error('/private/recent')) })
    )

    if (action === 'load') {
      await store.getState().loadRecent()
    } else {
      await store.getState().removeRecent(recent.id)
    }

    expectInternalError(store)
  })
})
