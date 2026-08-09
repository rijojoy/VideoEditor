import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  MEDIA_BROWSE_CHANNEL,
  MEDIA_DROP_CHANNEL,
  MEDIA_LIST_RECENTS_CHANNEL,
  MEDIA_OPEN_RECENT_CHANNEL,
  MEDIA_REMOVE_RECENT_CHANNEL
} from '../shared/media.js'

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  getPathForFile: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke },
  webUtils: { getPathForFile: electron.getPathForFile }
}))

import { createDesktopApi } from './index.js'

const recentId = '10000000-0000-4000-8000-000000000001'
const imported = {
  sessionId: '20000000-0000-4000-8000-000000000002',
  recentId,
  previewUrl: 'media://video/20000000-0000-4000-8000-000000000002',
  filename: 'clip.mp4',
  sizeBytes: 42,
  durationSeconds: 1,
  width: 16,
  height: 16,
  fps: 24,
  codec: 'h264',
  audioStreams: []
}

describe('preload media bridge', () => {
  beforeEach(() => {
    electron.invoke.mockReset()
    electron.getPathForFile.mockReset()
  })

  it('exposes a frozen narrow API without a generic path method', () => {
    const api = createDesktopApi()

    expect(Object.isFrozen(api)).toBe(true)
    expect(Object.keys(api).sort()).toEqual(
      [
        'browseVideo',
        'getAppInfo',
        'importDroppedFile',
        'listRecentVideos',
        'openRecentVideo',
        'removeRecentVideo'
      ].sort()
    )
    expect('importPath' in api).toBe(false)
  })

  it('reconstructs exact app info and rejects unknown keys', async () => {
    const source = { name: 'Editor', version: '1.0.0', platform: 'darwin' }
    electron.invoke.mockResolvedValueOnce(source)

    const parsed = await createDesktopApi().getAppInfo()

    expect(parsed).toEqual(source)
    expect(parsed).not.toBe(source)

    electron.invoke.mockResolvedValueOnce({ ...source, canonicalPath: '/private/app' })
    await expect(createDesktopApi().getAppInfo()).rejects.toThrow(
      'The desktop application service returned invalid data.'
    )
  })

  it('delegates browse and recent operations to fixed channels', async () => {
    electron.invoke.mockResolvedValue({ ok: true, value: imported })
    const api = createDesktopApi()

    await api.browseVideo()
    await api.openRecentVideo(recentId)
    electron.invoke.mockResolvedValueOnce({ ok: true, value: [] })
    await api.listRecentVideos()
    electron.invoke.mockResolvedValueOnce({ ok: true, value: undefined })
    await api.removeRecentVideo(recentId)

    expect(electron.invoke).toHaveBeenNthCalledWith(1, MEDIA_BROWSE_CHANNEL)
    expect(electron.invoke).toHaveBeenNthCalledWith(2, MEDIA_OPEN_RECENT_CHANNEL, recentId)
    expect(electron.invoke).toHaveBeenNthCalledWith(3, MEDIA_LIST_RECENTS_CHANNEL)
    expect(electron.invoke).toHaveBeenNthCalledWith(4, MEDIA_REMOVE_RECENT_CHANNEL, recentId)
  })

  it('extracts a dropped File path only through webUtils', async () => {
    const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    electron.getPathForFile.mockReturnValue('/trusted/clip.mp4')
    electron.invoke.mockResolvedValue({ ok: true, value: imported })

    await createDesktopApi().importDroppedFile(file)

    expect(electron.getPathForFile).toHaveBeenCalledWith(file)
    expect(electron.invoke).toHaveBeenCalledWith(MEDIA_DROP_CHANNEL, {
      trustedPath: '/trusted/clip.mp4'
    })
  })

  it('rejects empty dropped paths without invoking main', async () => {
    electron.getPathForFile.mockReturnValue('')

    const result = await createDesktopApi().importDroppedFile(new File([], 'clip.mp4'))

    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported-file' } })
    expect(electron.invoke).not.toHaveBeenCalled()
  })

  it.each([null, undefined, {}, { name: 'forged.mp4' }, '/private/clip.mp4'])(
    'rejects forged dropped values after consulting webUtils: %j',
    async (value) => {
      electron.getPathForFile.mockImplementation(() => {
        throw new TypeError('not a browser File')
      })
      const result = await createDesktopApi().importDroppedFile(value as File)

      expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
      expect(electron.getPathForFile).toHaveBeenCalledWith(value)
      expect(electron.invoke).not.toHaveBeenCalled()
    }
  )

  it('rebuilds webUtils and IPC exceptions as path-free internal errors', async () => {
    const secret = '/private/clip.mp4'
    electron.getPathForFile.mockImplementationOnce(() => {
      throw new Error(secret)
    })

    const webUtilsResult = await createDesktopApi().importDroppedFile(new File([], 'clip.mp4'))

    electron.invoke.mockRejectedValueOnce(new Error(secret))
    const ipcResult = await createDesktopApi().browseVideo()

    for (const result of [webUtilsResult, ipcResult]) {
      expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
      expect(JSON.stringify(result)).not.toContain(secret)
    }
  })

  it('rebuilds a forged non-string webUtils result as an internal error', async () => {
    electron.getPathForFile.mockReturnValue(undefined)

    const result = await createDesktopApi().importDroppedFile(new File([], 'clip.mp4'))

    expect(result).toMatchObject({ ok: false, error: { code: 'internal-error' } })
    expect(electron.invoke).not.toHaveBeenCalled()
  })

  it('converts malformed IPC responses to a path-free internal error', async () => {
    electron.invoke.mockResolvedValue({ ok: true, value: { canonicalPath: '/private/secret.mp4' } })

    const result = await createDesktopApi().browseVideo()

    expect(result).toEqual({
      ok: false,
      error: { code: 'internal-error', message: 'The desktop media service returned invalid data.' }
    })
    expect(JSON.stringify(result)).not.toContain('/private/secret.mp4')
  })
})
