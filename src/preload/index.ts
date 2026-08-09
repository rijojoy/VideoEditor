import { contextBridge, ipcRenderer, webUtils } from 'electron'

import { APP_INFO_CHANNEL, type AppInfo, type DesktopApi } from '../shared/app.js'
import {
  MEDIA_BROWSE_CHANNEL,
  MEDIA_DROP_CHANNEL,
  MEDIA_LIST_RECENTS_CHANNEL,
  MEDIA_OPEN_RECENT_CHANNEL,
  MEDIA_REMOVE_RECENT_CHANNEL,
  parseImportedVideoResult,
  parseRecentVideosResult,
  parseVoidMediaResult,
  type ImportedVideo,
  type MediaResult,
  type RecentVideo
} from '../shared/media.js'

const invalidMediaResponse = <T>(): MediaResult<T> => ({
  ok: false,
  error: {
    code: 'internal-error',
    message: 'The desktop media service returned invalid data.'
  }
})

const invokeUnknown = (channel: string, payload?: unknown): Promise<unknown> =>
  payload === undefined
    ? ipcRenderer.invoke(channel).then((value: unknown) => value)
    : ipcRenderer.invoke(channel, payload).then((value: unknown) => value)

const invokeMedia = async <T>(
  channel: string,
  parse: (value: unknown) => MediaResult<T> | null,
  payload?: unknown
): Promise<MediaResult<T>> => {
  try {
    const value = await invokeUnknown(channel, payload)
    return parse(value) ?? invalidMediaResponse()
  } catch {
    return invalidMediaResponse()
  }
}

const NODE_PLATFORMS: readonly NodeJS.Platform[] = [
  'aix',
  'android',
  'darwin',
  'freebsd',
  'haiku',
  'linux',
  'openbsd',
  'sunos',
  'win32',
  'cygwin',
  'netbsd'
]

const parseAppInfo = (value: unknown): AppInfo | null => {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 3 ||
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !('version' in value) ||
    typeof value.version !== 'string' ||
    !('platform' in value) ||
    typeof value.platform !== 'string'
  ) {
    return null
  }
  const platform = NODE_PLATFORMS.find((candidate) => candidate === value.platform)
  return platform === undefined ? null : { name: value.name, version: value.version, platform }
}

const getAppInfo = async (): Promise<AppInfo> => {
  let value: unknown
  try {
    value = await invokeUnknown(APP_INFO_CHANNEL)
  } catch {
    throw new Error('The desktop application service failed.')
  }
  const parsed = parseAppInfo(value)
  if (parsed === null) {
    throw new Error('The desktop application service returned invalid data.')
  }
  return parsed
}

const droppedFileFailure = (): MediaResult<ImportedVideo> => ({
  ok: false,
  error: {
    code: 'unsupported-file',
    message: 'The dropped item is not a local file.'
  }
})

export const createDesktopApi = (): DesktopApi =>
  Object.freeze({
    getAppInfo,
    browseVideo: () => invokeMedia<ImportedVideo>(MEDIA_BROWSE_CHANNEL, parseImportedVideoResult),
    importDroppedFile: (file: File) => {
      let path: string
      try {
        path = webUtils.getPathForFile(file)
      } catch {
        return Promise.resolve(invalidMediaResponse<ImportedVideo>())
      }
      if (typeof path !== 'string') {
        return Promise.resolve(invalidMediaResponse<ImportedVideo>())
      }
      return path.length === 0
        ? Promise.resolve(droppedFileFailure())
        : invokeMedia<ImportedVideo>(MEDIA_DROP_CHANNEL, parseImportedVideoResult, {
            trustedPath: path
          })
    },
    listRecentVideos: () =>
      invokeMedia<readonly RecentVideo[]>(MEDIA_LIST_RECENTS_CHANNEL, parseRecentVideosResult),
    openRecentVideo: (id: string) =>
      invokeMedia<ImportedVideo>(MEDIA_OPEN_RECENT_CHANNEL, parseImportedVideoResult, id),
    removeRecentVideo: (id: string) =>
      invokeMedia<undefined>(MEDIA_REMOVE_RECENT_CHANNEL, parseVoidMediaResult, id)
  })

contextBridge.exposeInMainWorld('desktopApi', createDesktopApi())
