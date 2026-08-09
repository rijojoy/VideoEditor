/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method */
import { describe, expect, it, vi } from 'vitest'

import {
  MEDIA_BROWSE_CHANNEL,
  MEDIA_DROP_CHANNEL,
  MEDIA_LIST_RECENTS_CHANNEL,
  MEDIA_OPEN_RECENT_CHANNEL,
  MEDIA_REMOVE_RECENT_CHANNEL
} from '../shared/media.js'
import type { ImportedVideo, MediaResult, RecentVideo } from '../shared/media.js'
import {
  createTrustedMediaSenderValidator,
  createInitialMediaIpcState,
  registerMediaIpc,
  type MediaIpcDependencies
} from './media-ipc.js'

const recentId = '10000000-0000-4000-8000-000000000001'

const createDependencies = (
  overrides: Partial<MediaIpcDependencies> = {}
): MediaIpcDependencies => ({
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/trusted/video.mp4'] }))
  },
  ipcMain: {
    handle: vi.fn(),
    removeHandler: vi.fn()
  },
  isTrustedSender: vi.fn(() => true),
  isCanonicalPath: vi.fn((path: string) => path.startsWith('/')),
  media: {
    importPath: vi.fn(async (): Promise<MediaResult<ImportedVideo>> => ({
      ok: false,
      error: { code: 'probe-failed', message: 'Failed.' }
    })),
    listRecent: vi.fn(async (): Promise<MediaResult<readonly RecentVideo[]>> => ({
      ok: true,
      value: []
    })),
    openRecent: vi.fn(async (): Promise<MediaResult<ImportedVideo>> => ({
      ok: false,
      error: { code: 'missing-file', message: 'Unavailable.' }
    })),
    removeRecent: vi.fn(async (): Promise<MediaResult<void>> => ({ ok: true, value: undefined }))
  },
  ...overrides
})

const registeredHandlers = (dependencies: MediaIpcDependencies) =>
  new Map(vi.mocked(dependencies.ipcMain.handle).mock.calls)

describe('registerMediaIpc', () => {
  it('trusts a production file document and its HashRouter fragments', () => {
    const webContents = {}
    const validate = createTrustedMediaSenderValidator(
      webContents,
      'file:///Applications/VideoEditor/resources/app/out/renderer/index.html'
    )
    const mainFrame = {
      url: 'file:///Applications/VideoEditor/resources/app/out/renderer/index.html#/editor'
    }

    expect(validate({ sender: webContents, senderFrame: mainFrame, mainFrame })).toBe(true)
  })

  it.each([
    'file:///Applications/VideoEditor/resources/app/out/renderer/other.html',
    'file:///Applications/VideoEditor/resources/app/out/renderer/index.html?mode=editor',
    'https://example.test/Applications/VideoEditor/resources/app/out/renderer/index.html',
    'not a document URL'
  ])('rejects a changed production file document target: %s', (actualUrl) => {
    const webContents = {}
    const mainFrame = { url: actualUrl }
    const validate = createTrustedMediaSenderValidator(
      webContents,
      'file:///Applications/VideoEditor/resources/app/out/renderer/index.html'
    )

    expect(validate({ sender: webContents, senderFrame: mainFrame, mainFrame })).toBe(false)
  })

  it('normalizes development root slashes and fragments without weakening identity checks', () => {
    const webContents = {}
    const validate = createTrustedMediaSenderValidator(webContents, 'http://127.0.0.1:45173')
    const mainFrame = { url: 'http://127.0.0.1:45173/#/editor' }

    expect(validate({ sender: webContents, senderFrame: mainFrame, mainFrame })).toBe(true)
    expect(validate({ sender: {}, senderFrame: mainFrame, mainFrame })).toBe(false)
    expect(
      validate({
        sender: webContents,
        senderFrame: { url: 'http://127.0.0.1:45173/#/editor' },
        mainFrame
      })
    ).toBe(false)
  })

  it.each([
    'https://127.0.0.1:45173/',
    'http://localhost:45173/',
    'http://127.0.0.1:45174/',
    'http://127.0.0.1:45173/editor',
    'http://127.0.0.1:45173//',
    'http://127.0.0.1:45173/?mode=editor',
    'http://user:password@127.0.0.1:45173/'
  ])('rejects a changed development document target: %s', (actualUrl) => {
    const webContents = {}
    const mainFrame = { url: actualUrl }
    const validate = createTrustedMediaSenderValidator(webContents, 'http://127.0.0.1:45173/')

    expect(validate({ sender: webContents, senderFrame: mainFrame, mainFrame })).toBe(false)
  })

  it('registers each handler once and tears each down', () => {
    const dependencies = createDependencies()
    const state = createInitialMediaIpcState()

    const firstTeardown = registerMediaIpc(dependencies, state)
    const secondTeardown = registerMediaIpc(dependencies, state)
    firstTeardown()
    secondTeardown()

    expect(dependencies.ipcMain.handle).toHaveBeenCalledTimes(5)
    expect(dependencies.ipcMain.removeHandler).toHaveBeenCalledTimes(5)
  })

  it('returns cancellation without importing when browse is cancelled', async () => {
    const dependencies = createDependencies({
      dialog: { showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })) }
    })
    registerMediaIpc(dependencies, createInitialMediaIpcState())

    const result = await registeredHandlers(dependencies).get(MEDIA_BROWSE_CHANNEL)?.({})

    expect(result).toEqual({
      ok: false,
      error: { code: 'cancelled', message: 'Video selection was cancelled.' }
    })
    expect(dependencies.media.importPath).not.toHaveBeenCalled()
  })

  it('imports the sole path returned by the native video dialog', async () => {
    const dependencies = createDependencies()
    registerMediaIpc(dependencies, createInitialMediaIpcState())

    await registeredHandlers(dependencies).get(MEDIA_BROWSE_CHANNEL)?.({})

    expect(dependencies.dialog.showOpenDialog).toHaveBeenCalledWith({
      properties: ['openFile'],
      filters: [
        {
          name: 'Videos',
          extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v']
        }
      ]
    })
    expect(dependencies.media.importPath).toHaveBeenCalledWith('/trusted/video.mp4')
  })

  it.each([
    undefined,
    null,
    1,
    {},
    [],
    '',
    '/trusted/video.mp4',
    { trustedPath: 'relative.mp4' },
    { trustedPath: '/trusted/video.mp4', canonicalPath: '/private/video.mp4' }
  ])('rejects invalid dropped-path payloads: %j', async (payload) => {
    const dependencies = createDependencies()
    registerMediaIpc(dependencies, createInitialMediaIpcState())

    const result = await registeredHandlers(dependencies).get(MEDIA_DROP_CHANNEL)?.({}, payload)

    expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
    expect(dependencies.media.importPath).not.toHaveBeenCalled()
  })

  it('accepts an absolute trusted dropped path from preload', async () => {
    const dependencies = createDependencies()
    registerMediaIpc(dependencies, createInitialMediaIpcState())

    await registeredHandlers(dependencies).get(MEDIA_DROP_CHANNEL)?.(
      {},
      { trustedPath: '/trusted/video.mp4' }
    )

    expect(dependencies.media.importPath).toHaveBeenCalledWith('/trusted/video.mp4')
  })

  it('rejects non-main-frame senders before invoking dependencies', async () => {
    const dependencies = createDependencies({ isTrustedSender: vi.fn(() => false) })
    registerMediaIpc(dependencies, createInitialMediaIpcState())

    const result = await registeredHandlers(dependencies).get(MEDIA_BROWSE_CHANNEL)?.({})

    expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
    expect(dependencies.dialog.showOpenDialog).not.toHaveBeenCalled()
  })

  it('rebuilds dialog and service rejections as internal errors', async () => {
    const dependencies = createDependencies({
      dialog: {
        showOpenDialog: vi.fn(async () => {
          throw new Error('/private/dialog')
        })
      },
      media: {
        importPath: vi.fn(async () => {
          throw new Error('/private/service')
        }),
        listRecent: vi.fn(async () => {
          throw new Error('/private/service')
        }),
        openRecent: vi.fn(async () => {
          throw new Error('/private/service')
        }),
        removeRecent: vi.fn(async () => {
          throw new Error('/private/service')
        })
      }
    })
    registerMediaIpc(dependencies, createInitialMediaIpcState())
    const handlers = registeredHandlers(dependencies)

    const results = [
      await handlers.get(MEDIA_BROWSE_CHANNEL)?.({}),
      await handlers.get(MEDIA_DROP_CHANNEL)?.({}, { trustedPath: '/trusted/video.mp4' }),
      await handlers.get(MEDIA_LIST_RECENTS_CHANNEL)?.({}),
      await handlers.get(MEDIA_OPEN_RECENT_CHANNEL)?.({}, recentId),
      await handlers.get(MEDIA_REMOVE_RECENT_CHANNEL)?.({}, recentId)
    ]

    for (const result of results) {
      expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
      expect(JSON.stringify(result)).not.toContain('/private')
    }
  })

  it('rolls back partial handler registration and remains retryable', () => {
    const dependencies = createDependencies()
    vi.mocked(dependencies.ipcMain.handle)
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw new Error('registration failed')
      })
    const state = createInitialMediaIpcState()

    expect(() => registerMediaIpc(dependencies, state)).toThrow('registration failed')
    expect(dependencies.ipcMain.removeHandler).toHaveBeenCalledWith(MEDIA_BROWSE_CHANNEL)
    expect(dependencies.ipcMain.removeHandler).toHaveBeenCalledWith(MEDIA_DROP_CHANNEL)
    expect(state.registered).toBe(false)

    vi.mocked(dependencies.ipcMain.handle).mockReset()
    expect(() => registerMediaIpc(dependencies, state)).not.toThrow()
    expect(state.registered).toBe(true)
  })

  it('validates recent IDs for open and remove while list accepts no payload', async () => {
    const dependencies = createDependencies()
    registerMediaIpc(dependencies, createInitialMediaIpcState())
    const handlers = registeredHandlers(dependencies)

    await handlers.get(MEDIA_LIST_RECENTS_CHANNEL)?.({})
    await handlers.get(MEDIA_OPEN_RECENT_CHANNEL)?.({}, recentId)
    await handlers.get(MEDIA_REMOVE_RECENT_CHANNEL)?.({}, recentId)
    const invalid = await handlers.get(MEDIA_OPEN_RECENT_CHANNEL)?.({}, '/private/video.mp4')

    expect(dependencies.media.listRecent).toHaveBeenCalledTimes(1)
    expect(dependencies.media.openRecent).toHaveBeenCalledWith(recentId)
    expect(dependencies.media.removeRecent).toHaveBeenCalledWith(recentId)
    expect(invalid).toMatchObject({ ok: false, error: { code: 'internal-error' } })
  })
})
