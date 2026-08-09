import type { ImportedVideo, MediaResult, RecentVideo } from '../shared/media.js'
import {
  MEDIA_BROWSE_CHANNEL,
  MEDIA_DROP_CHANNEL,
  MEDIA_LIST_RECENTS_CHANNEL,
  MEDIA_OPEN_RECENT_CHANNEL,
  MEDIA_REMOVE_RECENT_CHANNEL
} from '../shared/media.js'
import type { CanonicalPathValidator } from '../services/canonical-path.js'

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const MEDIA_CHANNELS = [
  MEDIA_BROWSE_CHANNEL,
  MEDIA_DROP_CHANNEL,
  MEDIA_LIST_RECENTS_CHANNEL,
  MEDIA_OPEN_RECENT_CHANNEL,
  MEDIA_REMOVE_RECENT_CHANNEL
] as const

type IpcHandler = (event: unknown, payload?: unknown) => unknown

export interface MediaIpcDependencies {
  readonly dialog: {
    showOpenDialog(options: {
      readonly properties: readonly ['openFile']
      readonly filters: readonly [{ readonly name: string; readonly extensions: readonly string[] }]
    }): Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>
  }
  readonly ipcMain: {
    handle(channel: string, listener: IpcHandler): void
    removeHandler(channel: string): void
  }
  readonly isTrustedSender: (event: unknown) => boolean
  readonly isCanonicalPath: CanonicalPathValidator
  readonly media: {
    importPath(path: string): Promise<MediaResult<ImportedVideo>>
    listRecent(): Promise<MediaResult<readonly RecentVideo[]>>
    openRecent(id: string): Promise<MediaResult<ImportedVideo>>
    removeRecent(id: string): Promise<MediaResult<void>>
  }
}

export interface MediaIpcState {
  registered: boolean
}

const invalidPayload = <T>(): MediaResult<T> => ({
  ok: false,
  error: { code: 'internal-error', message: 'Invalid media request.' }
})

const cancelled = (): MediaResult<ImportedVideo> => ({
  ok: false,
  error: { code: 'cancelled', message: 'Video selection was cancelled.' }
})

export const createInitialMediaIpcState = (): MediaIpcState => ({ registered: false })

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const normalizeDocumentUrl = (value: string): string | null => {
  try {
    const url = new URL(value)
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

export const createTrustedMediaSenderValidator = (
  registeredWebContents: object,
  allowedRendererUrl: string
) => {
  const normalizedAllowedUrl = normalizeDocumentUrl(allowedRendererUrl)
  return (event: unknown): boolean => {
    if (
      normalizedAllowedUrl === null ||
      !isRecord(event) ||
      event.sender !== registeredWebContents ||
      !isRecord(event.senderFrame) ||
      event.senderFrame !== event.mainFrame ||
      typeof event.senderFrame.url !== 'string'
    ) {
      return false
    }
    return normalizeDocumentUrl(event.senderFrame.url) === normalizedAllowedUrl
  }
}

const isTrustedDropPayload = (
  value: unknown,
  isCanonicalPath: CanonicalPathValidator
): value is Readonly<{ trustedPath: string }> =>
  isRecord(value) &&
  Object.keys(value).length === 1 &&
  typeof value.trustedPath === 'string' &&
  value.trustedPath.length > 0 &&
  isCanonicalPath(value.trustedPath)

const isDialogSelection = (
  value: unknown
): value is Readonly<{ canceled: boolean; filePaths: readonly string[] }> =>
  isRecord(value) &&
  Object.keys(value).every((key) => key === 'canceled' || key === 'filePaths') &&
  Object.keys(value).length === 2 &&
  typeof value.canceled === 'boolean' &&
  Array.isArray(value.filePaths) &&
  value.filePaths.every((path) => typeof path === 'string')

export const registerMediaIpc = (
  dependencies: MediaIpcDependencies,
  state: MediaIpcState
): (() => void) => {
  if (state.registered) {
    return () => undefined
  }

  const guarded =
    (operation: IpcHandler): IpcHandler =>
    async (event, payload) => {
      try {
        if (!dependencies.isTrustedSender(event)) {
          return invalidPayload()
        }
        return await operation(event, payload)
      } catch {
        return invalidPayload()
      }
    }

  const handlers: readonly (readonly [string, IpcHandler])[] = [
    [
      MEDIA_BROWSE_CHANNEL,
      guarded(async (_event, payload) => {
        if (payload !== undefined) {
          return invalidPayload()
        }
        const selection: unknown = await dependencies.dialog.showOpenDialog({
          properties: ['openFile'],
          filters: [
            {
              name: 'Videos',
              extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v']
            }
          ]
        })
        if (!isDialogSelection(selection)) {
          return invalidPayload()
        }
        if (selection.canceled) {
          return cancelled()
        }
        const selectedPath = selection.filePaths.length === 1 ? selection.filePaths[0] : undefined
        return selectedPath !== undefined && dependencies.isCanonicalPath(selectedPath)
          ? await dependencies.media.importPath(selectedPath)
          : invalidPayload()
      })
    ],
    [
      MEDIA_DROP_CHANNEL,
      guarded(async (_event, payload) =>
        isTrustedDropPayload(payload, dependencies.isCanonicalPath)
          ? await dependencies.media.importPath(payload.trustedPath)
          : invalidPayload()
      )
    ],
    [
      MEDIA_LIST_RECENTS_CHANNEL,
      guarded(async (_event, payload) =>
        payload === undefined ? await dependencies.media.listRecent() : invalidPayload()
      )
    ],
    [
      MEDIA_OPEN_RECENT_CHANNEL,
      guarded(async (_event, payload) =>
        typeof payload === 'string' && UUID_V4_PATTERN.test(payload)
          ? await dependencies.media.openRecent(payload)
          : invalidPayload()
      )
    ],
    [
      MEDIA_REMOVE_RECENT_CHANNEL,
      guarded(async (_event, payload) =>
        typeof payload === 'string' && UUID_V4_PATTERN.test(payload)
          ? await dependencies.media.removeRecent(payload)
          : invalidPayload()
      )
    ]
  ]

  const registeredChannels: string[] = []
  try {
    for (const [channel, handler] of handlers) {
      dependencies.ipcMain.handle(channel, handler)
      registeredChannels.push(channel)
    }
    state.registered = true
  } catch (error) {
    for (const channel of registeredChannels.reverse()) {
      try {
        dependencies.ipcMain.removeHandler(channel)
      } catch {
        // Continue rolling back every successfully registered handler.
      }
    }
    throw error
  }

  let tornDown = false
  return () => {
    if (tornDown) {
      return
    }
    tornDown = true
    for (const channel of [...MEDIA_CHANNELS].reverse()) {
      try {
        dependencies.ipcMain.removeHandler(channel)
      } catch {
        // Cleanup remains idempotent and attempts every handler.
      }
    }
    state.registered = false
  }
}
