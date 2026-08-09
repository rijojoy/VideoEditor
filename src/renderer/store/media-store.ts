import type { DesktopApi } from '@shared/app'
import type { ImportedVideo, MediaErrorCode, MediaResult, RecentVideo } from '@shared/media'
import { create } from 'zustand'

export type MediaStatus = 'idle' | 'selecting' | 'probing' | 'ready' | 'failed'

export interface RendererMediaError {
  readonly code: MediaErrorCode
  readonly message: string
}

export interface MediaStore {
  readonly status: MediaStatus
  readonly requestId: number
  readonly recentGeneration: number
  readonly selectedVideo: ImportedVideo | null
  readonly recents: readonly RecentVideo[]
  readonly error: RendererMediaError | null
  readonly browse: () => Promise<void>
  readonly importDroppedFile: (file: File) => Promise<void>
  readonly loadRecent: () => Promise<void>
  readonly openRecent: (id: string) => Promise<void>
  readonly removeRecent: (id: string) => Promise<void>
  readonly clearError: () => void
}

const safeMessages: Readonly<Record<Exclude<MediaErrorCode, 'cancelled'>, string>> = {
  'unsupported-file': 'Choose a supported video file.',
  'missing-file': 'This video is no longer available.',
  'unreadable-file': 'This video cannot be read.',
  'probe-timeout': 'Video inspection timed out. Try another video.',
  'probe-failed': 'Video inspection failed. Try another video.',
  'malformed-metadata': 'The video metadata could not be read.',
  'probe-output-too-large': 'The video contains too much metadata to inspect.',
  'internal-error': 'Video import could not be completed.'
}

const toSafeError = (code: Exclude<MediaErrorCode, 'cancelled'>): RendererMediaError => ({
  code,
  message: safeMessages[code]
})

const desktopDependencies: DesktopApi = {
  getAppInfo: () => window.desktopApi.getAppInfo(),
  browseVideo: () => window.desktopApi.browseVideo(),
  importDroppedFile: (file) => window.desktopApi.importDroppedFile(file),
  listRecentVideos: () => window.desktopApi.listRecentVideos(),
  openRecentVideo: (id) => window.desktopApi.openRecentVideo(id),
  removeRecentVideo: (id) => window.desktopApi.removeRecentVideo(id)
}

export const createMediaStore = (dependencies: DesktopApi) =>
  create<MediaStore>((set, get) => {
    const beginRequest = (status: 'selecting' | 'probing'): number => {
      const requestId = get().requestId + 1
      set({ requestId, status, error: null })
      return requestId
    }

    const beginRecentRequest = (): number => {
      const recentGeneration = get().recentGeneration + 1
      set({ recentGeneration })
      return recentGeneration
    }

    const setInternalImportError = (requestId: number): void => {
      if (get().requestId !== requestId) {
        return
      }
      set({ status: 'failed', error: toSafeError('internal-error') })
    }

    const refreshRecent = async (): Promise<void> => {
      const recentGeneration = beginRecentRequest()
      try {
        const result = await dependencies.listRecentVideos()
        if (get().recentGeneration !== recentGeneration) {
          return
        }
        if (result.ok) {
          set({ recents: result.value, error: null })
        } else if (result.error.code !== 'cancelled') {
          set({ error: toSafeError(result.error.code) })
        }
      } catch {
        if (get().recentGeneration === recentGeneration) {
          set({ error: toSafeError('internal-error') })
        }
      }
    }

    const finishImport = async (
      requestId: number,
      resultPromise: Promise<MediaResult<ImportedVideo>>
    ): Promise<void> => {
      let result: MediaResult<ImportedVideo>
      try {
        result = await resultPromise
      } catch {
        setInternalImportError(requestId)
        return
      }
      if (get().requestId !== requestId) {
        return
      }
      if (result.ok) {
        set({ status: 'ready', selectedVideo: result.value, error: null })
        await refreshRecent()
        return
      }
      if (result.error.code === 'cancelled') {
        set({ status: 'idle', error: null })
        return
      }
      set({ status: 'failed', error: toSafeError(result.error.code) })
    }

    return {
      status: 'idle',
      requestId: 0,
      recentGeneration: 0,
      selectedVideo: null,
      recents: [],
      error: null,
      browse: async () => {
        const requestId = beginRequest('selecting')
        let resultPromise: Promise<MediaResult<ImportedVideo>>
        try {
          resultPromise = dependencies.browseVideo()
        } catch {
          setInternalImportError(requestId)
          return
        }
        await Promise.resolve()
        if (get().requestId === requestId) {
          set({ status: 'probing' })
        }
        await finishImport(requestId, resultPromise)
      },
      importDroppedFile: async (file) => {
        const requestId = beginRequest('probing')
        try {
          await finishImport(requestId, dependencies.importDroppedFile(file))
        } catch {
          setInternalImportError(requestId)
        }
      },
      loadRecent: refreshRecent,
      openRecent: async (id) => {
        const requestId = beginRequest('probing')
        try {
          await finishImport(requestId, dependencies.openRecentVideo(id))
        } catch {
          setInternalImportError(requestId)
        }
      },
      removeRecent: async (id) => {
        const recentGeneration = beginRecentRequest()
        try {
          const result = await dependencies.removeRecentVideo(id)
          if (get().recentGeneration !== recentGeneration) {
            return
          }
          if (result.ok) {
            set((state) => ({
              recents: state.recents.filter((entry) => entry.id !== id),
              error: null
            }))
          } else if (result.error.code !== 'cancelled') {
            set({ error: toSafeError(result.error.code) })
          }
        } catch {
          if (get().recentGeneration === recentGeneration) {
            set({ error: toSafeError('internal-error') })
          }
        }
      },
      clearError: () => {
        set((state) => ({
          status: state.selectedVideo === null ? 'idle' : 'ready',
          error: null
        }))
      }
    }
  })

export const useMediaStore = createMediaStore(desktopDependencies)
