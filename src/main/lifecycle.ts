import { join } from 'node:path'

import type { AppInfo } from '../shared/app.js'
import { APP_INFO_CHANNEL } from '../shared/app.js'

import { DEVELOPMENT_RENDERER_URL } from './renderer-csp.js'
import { isAllowedNavigation } from './window.js'

export interface NavigationEventLike {
  preventDefault: () => void
}

export interface MainWindowLike {
  once: (eventName: 'ready-to-show', handler: () => void) => void
  show: () => void
  loadURL: (url: string) => Promise<void>
  readonly webContents: {
    on: (
      eventName: 'will-navigate',
      handler: (event: NavigationEventLike, targetUrl: string) => void
    ) => void
    setWindowOpenHandler: (handler: () => { action: 'deny' }) => void
  }
}

export interface DesktopLifecycleState {
  appInfoHandlerRegistered: boolean
  mediaInitialized: boolean
  mediaTornDown: boolean
}

export type PermissionCheckHandlerLike = (
  webContents: unknown,
  permission: string,
  requestingOrigin: string,
  details: unknown
) => boolean

export type PermissionRequestHandlerLike = (
  webContents: unknown,
  permission: string,
  callback: (permissionGranted: boolean) => void,
  details: unknown
) => void

export interface DesktopLifecycleDependencies<TWindow extends MainWindowLike = MainWindowLike> {
  readonly app: {
    readonly isPackaged: boolean
    readonly name: string
    getVersion: () => string
    whenReady: () => Promise<void>
    on: (eventName: 'activate' | 'before-quit' | 'window-all-closed', handler: () => void) => void
    quit: () => void
  }
  readonly browserWindows: {
    getAllWindows: () => readonly unknown[]
  }
  readonly createWindow: (preloadPath: string) => TWindow
  readonly env: {
    readonly ELECTRON_RENDERER_URL?: string
  }
  readonly ipcMain: {
    handle: (channel: string, listener: (event?: unknown, payload?: unknown) => unknown) => void
    removeHandler: (channel: string) => void
  }
  readonly log: {
    info: (message: string) => void
    error: (message: string, reason: unknown) => void
  }
  readonly media: {
    initialize: () => Promise<void>
    teardown: () => void
    clearSessions: () => void
    attachSessionRevocation: (window: TWindow) => void
  }
  readonly paths: {
    readonly preloadPath: string
    readonly productionRendererUrl: string
  }
  readonly platform: {
    readonly platform: NodeJS.Platform
  }
  readonly session: {
    setPermissionCheckHandler: (handler: PermissionCheckHandlerLike) => void
    setPermissionRequestHandler: (handler: PermissionRequestHandlerLike) => void
  }
  readonly process: {
    on: (
      eventName: 'uncaughtException' | 'unhandledRejection',
      handler: (reason: unknown) => void
    ) => void
    off: (
      eventName: 'uncaughtException' | 'unhandledRejection',
      handler: (reason: unknown) => void
    ) => void
  }
  readonly terminate: (exitCode: number) => void
}

export const createInitialLifecycleState = (): DesktopLifecycleState => ({
  appInfoHandlerRegistered: false,
  mediaInitialized: false,
  mediaTornDown: false
})

export const createPreloadPath = (mainDirectory: string): string =>
  join(mainDirectory, '../preload/index.cjs')

export const createRendererUrl = (
  isPackaged: boolean,
  env: DesktopLifecycleDependencies['env'],
  productionRendererUrl: string
): string => {
  if (isPackaged) {
    return productionRendererUrl
  }

  const developmentUrl = env.ELECTRON_RENDERER_URL

  if (developmentUrl === undefined || developmentUrl.length === 0) {
    return productionRendererUrl
  }

  try {
    const parsedDevelopmentUrl = new URL(developmentUrl)
    const hasExactDevelopmentTarget =
      parsedDevelopmentUrl.origin === DEVELOPMENT_RENDERER_URL &&
      parsedDevelopmentUrl.pathname === '/' &&
      parsedDevelopmentUrl.search === '' &&
      parsedDevelopmentUrl.hash === '' &&
      parsedDevelopmentUrl.username === '' &&
      parsedDevelopmentUrl.password === ''

    if (hasExactDevelopmentTarget) {
      return developmentUrl
    }
  } catch {
    return productionRendererUrl
  }

  return productionRendererUrl
}

export const registerPermissionHandlers = <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>
): void => {
  dependencies.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  dependencies.session.setPermissionCheckHandler(() => false)
}

export const registerAppInfoIpc = <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>,
  state: DesktopLifecycleState
): (() => void) => {
  if (state.appInfoHandlerRegistered) {
    return () => undefined
  }

  dependencies.ipcMain.handle(APP_INFO_CHANNEL, (): AppInfo => {
    return {
      name: dependencies.app.name,
      version: dependencies.app.getVersion(),
      platform: dependencies.platform.platform
    }
  })

  state.appInfoHandlerRegistered = true
  let cleaned = false
  return () => {
    if (cleaned) {
      return
    }
    cleaned = true
    dependencies.ipcMain.removeHandler(APP_INFO_CHANNEL)
    state.appInfoHandlerRegistered = false
  }
}

type FatalHandler = (message: string, reason: unknown) => void

export const createFatalHandler = <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>
): FatalHandler => {
  let handled = false
  return (message, reason) => {
    if (handled) {
      return
    }
    handled = true
    try {
      dependencies.media.teardown()
    } catch {
      // Fatal exit must proceed even if media cleanup is already damaged.
    }
    try {
      dependencies.log.error(message, reason)
    } catch {
      // Fatal exit must not depend on diagnostics.
    }
    dependencies.terminate(1)
  }
}

export const registerFatalErrorHandlers = <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>,
  handleFatal: FatalHandler = createFatalHandler(dependencies)
): (() => void) => {
  const onUncaughtException = (error: unknown): void => {
    handleFatal('Uncaught exception', error)
  }

  const onUnhandledRejection = (reason: unknown): void => {
    handleFatal('Unhandled rejection', reason)
  }

  dependencies.process.on('uncaughtException', onUncaughtException)
  try {
    dependencies.process.on('unhandledRejection', onUnhandledRejection)
  } catch (error) {
    dependencies.process.off('uncaughtException', onUncaughtException)
    throw error
  }

  let cleaned = false
  return () => {
    if (cleaned) {
      return
    }
    cleaned = true
    dependencies.process.off('unhandledRejection', onUnhandledRejection)
    dependencies.process.off('uncaughtException', onUncaughtException)
  }
}

export interface MediaSessionRevocationEvents {
  onNavigation(handler: (isMainFrame: boolean) => void): void
  onRenderProcessGone(handler: () => void): void
}

export const registerMediaSessionRevocation = (
  events: MediaSessionRevocationEvents,
  clearSessions: () => void
): void => {
  events.onNavigation((isMainFrame) => {
    if (isMainFrame) {
      clearSessions()
    }
  })
  events.onRenderProcessGone(clearSessions)
}

export const createMainWindow = <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>,
  handleFatal: FatalHandler = createFatalHandler(dependencies)
): TWindow => {
  const rendererUrl = createRendererUrl(
    dependencies.app.isPackaged,
    dependencies.env,
    dependencies.paths.productionRendererUrl
  )
  const window = dependencies.createWindow(dependencies.paths.preloadPath)
  dependencies.media.attachSessionRevocation(window)

  window.once('ready-to-show', () => {
    window.show()
  })

  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedNavigation(targetUrl, rendererUrl)) {
      event.preventDefault()
    }
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  window.loadURL(rendererUrl).catch((error: unknown) => {
    handleFatal('Failed to load renderer', error)
  })

  return window
}

export const startDesktopApp = async <TWindow extends MainWindowLike>(
  dependencies: DesktopLifecycleDependencies<TWindow>,
  state: DesktopLifecycleState = createInitialLifecycleState()
): Promise<void> => {
  dependencies.log.info('Starting Offline Subtitle Editor')
  const handleFatal = createFatalHandler(dependencies)
  const startupCleanups: (() => void)[] = []
  const rollbackStartup = (): void => {
    for (const cleanup of startupCleanups.reverse()) {
      try {
        cleanup()
      } catch {
        // Continue rolling back every startup registration.
      }
    }
  }

  try {
    startupCleanups.push(registerFatalErrorHandlers(dependencies, handleFatal))
    startupCleanups.push(registerAppInfoIpc(dependencies, state))
    await dependencies.app.whenReady()
  } catch (error: unknown) {
    rollbackStartup()
    dependencies.log.error('Electron failed to start', error)
    dependencies.terminate(1)
    return
  }

  try {
    if (!state.mediaInitialized) {
      await dependencies.media.initialize()
      state.mediaInitialized = true
    }
  } catch {
    try {
      dependencies.media.teardown()
    } catch {
      // Startup still fails closed when cleanup itself fails.
    }
    rollbackStartup()
    dependencies.log.error('Media services failed to start', 'initialization error')
    dependencies.terminate(1)
    return
  }

  dependencies.app.on('before-quit', () => {
    if (!state.mediaTornDown) {
      state.mediaTornDown = true
      dependencies.media.teardown()
      rollbackStartup()
    }
  })

  registerPermissionHandlers(dependencies)
  createMainWindow(dependencies, handleFatal)

  dependencies.app.on('activate', () => {
    if (dependencies.browserWindows.getAllWindows().length === 0) {
      createMainWindow(dependencies, handleFatal)
    }
  })

  dependencies.app.on('window-all-closed', () => {
    if (dependencies.platform.platform !== 'darwin') {
      dependencies.app.quit()
    }
  })
}
