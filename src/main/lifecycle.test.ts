/* eslint-disable @typescript-eslint/require-await */
import { describe, expect, it, vi } from 'vitest'

import { APP_INFO_CHANNEL } from '../shared/app.js'

import {
  createInitialLifecycleState,
  createMainWindow,
  createPreloadPath,
  createRendererUrl,
  registerFatalErrorHandlers,
  registerMediaSessionRevocation,
  registerAppInfoIpc,
  startDesktopApp,
  type DesktopLifecycleDependencies,
  type MainWindowLike,
  type NavigationEventLike,
  type PermissionCheckHandlerLike,
  type PermissionRequestHandlerLike
} from './lifecycle.js'

type AppEvent = 'activate' | 'before-quit' | 'window-all-closed'
type ProcessEvent = 'uncaughtException' | 'unhandledRejection'

interface TestWindow extends MainWindowLike {
  readonly readyHandler: () => void
  readonly navigateHandler: (event: NavigationEventLike, targetUrl: string) => void
  readonly openHandler: () => { action: 'deny' }
}

interface CapturedPermissionHandlers {
  check?: PermissionCheckHandlerLike
  request?: PermissionRequestHandlerLike
}

const createTestWindow = (): TestWindow => {
  let readyHandler: (() => void) | undefined
  let navigateHandler: ((event: NavigationEventLike, targetUrl: string) => void) | undefined
  let openHandler: (() => { action: 'deny' }) | undefined

  return {
    once: vi.fn((eventName: 'ready-to-show', handler: () => void) => {
      expect(eventName).toBe('ready-to-show')
      readyHandler = handler
    }),
    show: vi.fn(),
    loadURL: vi.fn(() => Promise.resolve()),
    webContents: {
      on: vi.fn(
        (
          eventName: 'will-navigate',
          handler: (event: NavigationEventLike, targetUrl: string) => void
        ) => {
          expect(eventName).toBe('will-navigate')
          navigateHandler = handler
        }
      ),
      setWindowOpenHandler: vi.fn((handler: () => { action: 'deny' }) => {
        openHandler = handler
      })
    },
    get readyHandler() {
      if (readyHandler === undefined) {
        throw new Error('ready-to-show handler was not registered')
      }

      return readyHandler
    },
    get navigateHandler() {
      if (navigateHandler === undefined) {
        throw new Error('will-navigate handler was not registered')
      }

      return navigateHandler
    },
    get openHandler() {
      if (openHandler === undefined) {
        throw new Error('window open handler was not registered')
      }

      return openHandler
    }
  }
}

const createDependencies = (
  overrides: Partial<DesktopLifecycleDependencies<TestWindow>> = {}
): DesktopLifecycleDependencies<TestWindow> => {
  const appHandlers = new Map<AppEvent, () => void>()
  const processHandlers = new Map<ProcessEvent, (reason: unknown) => void>()
  const windows: TestWindow[] = []

  const dependencies: DesktopLifecycleDependencies<TestWindow> = {
    app: {
      isPackaged: false,
      name: 'Offline Subtitle Editor',
      getVersion: vi.fn(() => '0.1.0'),
      whenReady: vi.fn(() => Promise.resolve()),
      on: vi.fn((eventName: AppEvent, handler: () => void) => {
        appHandlers.set(eventName, handler)
      }),
      quit: vi.fn()
    },
    browserWindows: {
      getAllWindows: vi.fn(() => windows)
    },
    createWindow: vi.fn(() => {
      const window = createTestWindow()
      windows.push(window)
      return window
    }),
    env: {},
    ipcMain: {
      handle: vi.fn(),
      removeHandler: vi.fn()
    },
    log: {
      info: vi.fn(),
      error: vi.fn()
    },
    media: {
      initialize: vi.fn(async () => undefined),
      teardown: vi.fn(),
      clearSessions: vi.fn(),
      attachSessionRevocation: vi.fn()
    },
    paths: {
      preloadPath: '/safe/preload.js',
      productionRendererUrl: 'file:///app/out/renderer/index.html'
    },
    platform: {
      platform: 'linux'
    },
    session: {
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    },
    process: {
      on: vi.fn((eventName: ProcessEvent, handler: (reason: unknown) => void) => {
        processHandlers.set(eventName, handler)
      }),
      off: vi.fn()
    },
    terminate: vi.fn()
  }

  return Object.assign(dependencies, overrides)
}

describe('registerAppInfoIpc', () => {
  it('registers the app info channel once and serves real application identity', () => {
    const dependencies = createDependencies()
    const state = createInitialLifecycleState()

    registerAppInfoIpc(dependencies, state)
    registerAppInfoIpc(dependencies, state)

    expect(vi.mocked(dependencies.ipcMain.handle)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(dependencies.ipcMain.handle)).toHaveBeenCalledWith(
      APP_INFO_CHANNEL,
      expect.any(Function)
    )

    const handler = vi.mocked(dependencies.ipcMain.handle).mock.calls[0]?.[1]
    expect(handler?.()).toEqual({
      name: 'Offline Subtitle Editor',
      version: '0.1.0',
      platform: 'linux'
    })
  })
})

describe('createRendererUrl', () => {
  const productionRendererUrl = 'file:///app/out/renderer/index.html'
  const configuredDevelopmentUrl = 'http://127.0.0.1:45173'

  it('uses only the exact configured loopback development URL', () => {
    expect(
      createRendererUrl(
        false,
        { ELECTRON_RENDERER_URL: configuredDevelopmentUrl },
        productionRendererUrl
      )
    ).toBe(configuredDevelopmentUrl)
  })

  it('uses the production renderer URL when development URL is absent', () => {
    expect(createRendererUrl(false, {}, productionRendererUrl)).toBe(productionRendererUrl)
  })

  it.each([
    'https://127.0.0.1:45173',
    'http://localhost:45173',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:45173.evil.example',
    'http://user:password@127.0.0.1:45173',
    'http://127.0.0.1:45173/evil',
    'not a url'
  ])('ignores an invalid or malicious development URL: %s', (developmentUrl) => {
    expect(
      createRendererUrl(false, { ELECTRON_RENDERER_URL: developmentUrl }, productionRendererUrl)
    ).toBe(productionRendererUrl)
  })

  it('always uses the bundled renderer when the app is packaged', () => {
    expect(
      createRendererUrl(
        true,
        { ELECTRON_RENDERER_URL: configuredDevelopmentUrl },
        productionRendererUrl
      )
    ).toBe(productionRendererUrl)
  })
})

describe('createPreloadPath', () => {
  it('targets the CommonJS preload bundle required by Electron sandboxing', () => {
    expect(createPreloadPath('/app/out/main')).toBe('/app/out/preload/index.cjs')
  })
})

describe('createMainWindow', () => {
  it('loads the selected renderer target and wires secure navigation behavior', () => {
    const dependencies = createDependencies({
      env: { ELECTRON_RENDERER_URL: 'http://127.0.0.1:45173' }
    })
    const window = createMainWindow(dependencies)
    const preventDefault = vi.fn()

    window.navigateHandler({ preventDefault }, 'https://example.com')
    window.readyHandler()

    expect(vi.mocked(dependencies.createWindow)).toHaveBeenCalledWith('/safe/preload.js')
    expect(vi.mocked(window.loadURL)).toHaveBeenCalledWith('http://127.0.0.1:45173')
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(window.openHandler()).toEqual({ action: 'deny' })
    expect(vi.mocked(window.show)).toHaveBeenCalledTimes(1)
    expect(dependencies.media.attachSessionRevocation).toHaveBeenCalledWith(window)
  })

  it('logs and terminates when the renderer cannot load', async () => {
    const loadError = new Error('renderer unavailable')
    const window = createTestWindow()
    vi.mocked(window.loadURL).mockRejectedValue(loadError)
    const dependencies = createDependencies({
      createWindow: vi.fn(() => window)
    })

    createMainWindow(dependencies)
    await Promise.resolve()

    expect(vi.mocked(dependencies.log.error)).toHaveBeenCalledWith(
      'Failed to load renderer',
      loadError
    )
    expect(dependencies.media.teardown).toHaveBeenCalledTimes(1)
    expect(vi.mocked(dependencies.media.teardown).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(dependencies.terminate).mock.invocationCallOrder[0] ?? Infinity
    )
    expect(vi.mocked(dependencies.terminate)).toHaveBeenCalledWith(1)
  })
})

describe('registerMediaSessionRevocation', () => {
  it('clears sessions on main-frame navigation and render-process teardown only', () => {
    let navigationHandler: ((isMainFrame: boolean) => void) | undefined
    let goneHandler: (() => void) | undefined
    const clearSessions = vi.fn()

    registerMediaSessionRevocation(
      {
        onNavigation: (handler) => {
          navigationHandler = handler
        },
        onRenderProcessGone: (handler) => {
          goneHandler = handler
        }
      },
      clearSessions
    )
    navigationHandler?.(false)
    navigationHandler?.(true)
    goneHandler?.()

    expect(clearSessions).toHaveBeenCalledTimes(2)
  })
})

describe('startDesktopApp', () => {
  it('initializes media after readiness but before window creation', async () => {
    const order: string[] = []
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(async () => {
          order.push('ready')
        }),
        on: vi.fn(),
        quit: vi.fn()
      },
      media: {
        initialize: vi.fn(async () => {
          order.push('media')
        }),
        teardown: vi.fn(),
        clearSessions: vi.fn(),
        attachSessionRevocation: vi.fn()
      },
      createWindow: vi.fn(() => {
        order.push('window')
        return createTestWindow()
      })
    })

    await startDesktopApp(dependencies)

    expect(order).toEqual(['ready', 'media', 'window'])
    expect(dependencies.media.initialize).toHaveBeenCalledTimes(1)
  })

  it('tears media down once during application teardown', async () => {
    const appHandlers = new Map<AppEvent, () => void>()
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(() => Promise.resolve()),
        on: vi.fn((eventName: AppEvent, handler: () => void) => {
          appHandlers.set(eventName, handler)
        }),
        quit: vi.fn()
      }
    })

    await startDesktopApp(dependencies)
    appHandlers.get('before-quit')?.()
    appHandlers.get('before-quit')?.()

    expect(dependencies.media.teardown).toHaveBeenCalledTimes(1)
  })

  it('does not create a window when media initialization fails', async () => {
    const dependencies = createDependencies({
      media: {
        initialize: vi.fn(async () => {
          throw new Error('/private/userData')
        }),
        teardown: vi.fn(),
        clearSessions: vi.fn(),
        attachSessionRevocation: vi.fn()
      }
    })

    await startDesktopApp(dependencies)

    expect(dependencies.createWindow).not.toHaveBeenCalled()
    expect(dependencies.terminate).toHaveBeenCalledWith(1)
    expect(dependencies.media.teardown).toHaveBeenCalledTimes(1)
    expect(dependencies.ipcMain.removeHandler).toHaveBeenCalledWith(APP_INFO_CHANNEL)
    expect(JSON.stringify(vi.mocked(dependencies.log.error).mock.calls)).not.toContain(
      '/private/userData'
    )
  })

  it('creates a window after readiness and recreates it on macOS activation when none remain', async () => {
    const appHandlers = new Map<AppEvent, () => void>()
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(() => Promise.resolve()),
        on: vi.fn((eventName: AppEvent, handler: () => void) => {
          appHandlers.set(eventName, handler)
        }),
        quit: vi.fn()
      },
      browserWindows: {
        getAllWindows: vi.fn(() => [])
      },
      platform: {
        platform: 'darwin'
      }
    })

    await startDesktopApp(dependencies)
    appHandlers.get('activate')?.()
    appHandlers.get('window-all-closed')?.()

    expect(vi.mocked(dependencies.createWindow)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(dependencies.app.quit)).not.toHaveBeenCalled()
  })

  it('quits on window-all-closed outside macOS', async () => {
    const appHandlers = new Map<AppEvent, () => void>()
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(() => Promise.resolve()),
        on: vi.fn((eventName: AppEvent, handler: () => void) => {
          appHandlers.set(eventName, handler)
        }),
        quit: vi.fn()
      },
      platform: {
        platform: 'linux'
      }
    })

    await startDesktopApp(dependencies)
    appHandlers.get('window-all-closed')?.()

    expect(vi.mocked(dependencies.app.quit)).toHaveBeenCalledTimes(1)
  })

  it('logs and terminates with a non-zero code when startup fails', async () => {
    const startupError = new Error('boot failed')
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(() => Promise.reject(startupError)),
        on: vi.fn(),
        quit: vi.fn()
      }
    })

    await startDesktopApp(dependencies)

    expect(vi.mocked(dependencies.log.error)).toHaveBeenCalledWith(
      'Electron failed to start',
      startupError
    )
    expect(vi.mocked(dependencies.terminate)).toHaveBeenCalledWith(1)
    expect(vi.mocked(dependencies.createWindow)).not.toHaveBeenCalled()
  })

  it('installs deny-by-default permission handlers only after readiness', async () => {
    const capturedHandlers: CapturedPermissionHandlers = {}
    let markReady: (() => void) | undefined
    const ready = new Promise<void>((resolve) => {
      markReady = resolve
    })
    const dependencies = createDependencies({
      app: {
        isPackaged: false,
        name: 'Offline Subtitle Editor',
        getVersion: vi.fn(() => '0.1.0'),
        whenReady: vi.fn(() => ready),
        on: vi.fn(),
        quit: vi.fn()
      },
      session: {
        setPermissionCheckHandler: vi.fn((handler: PermissionCheckHandlerLike) => {
          capturedHandlers.check = handler
        }),
        setPermissionRequestHandler: vi.fn((handler: PermissionRequestHandlerLike) => {
          capturedHandlers.request = handler
        })
      }
    })

    const starting = startDesktopApp(dependencies)
    expect(dependencies.session.setPermissionCheckHandler).not.toHaveBeenCalled()
    expect(dependencies.session.setPermissionRequestHandler).not.toHaveBeenCalled()

    markReady?.()
    await starting

    const permissionDecision = vi.fn()
    capturedHandlers.request?.({}, 'media', permissionDecision, {})

    expect(capturedHandlers.check?.({}, 'clipboard-read', 'https://example.com', {})).toBe(false)
    expect(permissionDecision).toHaveBeenCalledWith(false)
  })
})

describe('registerFatalErrorHandlers', () => {
  it('logs uncaught exceptions and terminates with a non-zero code', () => {
    const processHandlers = new Map<ProcessEvent, (reason: unknown) => void>()
    const dependencies = createDependencies({
      process: {
        on: vi.fn((eventName: ProcessEvent, handler: (reason: unknown) => void) => {
          processHandlers.set(eventName, handler)
        }),
        off: vi.fn()
      }
    })
    const error = new Error('fatal')

    registerFatalErrorHandlers(dependencies)
    processHandlers.get('uncaughtException')?.(error)

    expect(vi.mocked(dependencies.log.error)).toHaveBeenCalledWith('Uncaught exception', error)
    expect(dependencies.media.teardown).toHaveBeenCalledTimes(1)
    expect(vi.mocked(dependencies.terminate)).toHaveBeenCalledWith(1)
  })

  it('logs unhandled rejections and terminates with a non-zero code', () => {
    const processHandlers = new Map<ProcessEvent, (reason: unknown) => void>()
    const dependencies = createDependencies({
      process: {
        on: vi.fn((eventName: ProcessEvent, handler: (reason: unknown) => void) => {
          processHandlers.set(eventName, handler)
        }),
        off: vi.fn()
      }
    })
    const reason = new Error('rejected')

    registerFatalErrorHandlers(dependencies)
    processHandlers.get('unhandledRejection')?.(reason)

    expect(vi.mocked(dependencies.log.error)).toHaveBeenCalledWith('Unhandled rejection', reason)
    expect(dependencies.media.teardown).toHaveBeenCalledTimes(1)
    expect(vi.mocked(dependencies.terminate)).toHaveBeenCalledWith(1)
  })

  it('still logs and exits when fatal media cleanup throws', () => {
    const processHandlers = new Map<ProcessEvent, (reason: unknown) => void>()
    const dependencies = createDependencies({
      media: {
        initialize: vi.fn(async () => undefined),
        teardown: vi.fn(() => {
          throw new Error('/private/cleanup')
        }),
        clearSessions: vi.fn(),
        attachSessionRevocation: vi.fn()
      },
      process: {
        on: vi.fn((eventName: ProcessEvent, handler: (reason: unknown) => void) => {
          processHandlers.set(eventName, handler)
        }),
        off: vi.fn()
      }
    })

    expect(() => processHandlers.get('uncaughtException')?.(new Error('fatal'))).not.toThrow()
    registerFatalErrorHandlers(dependencies)
    expect(() => processHandlers.get('uncaughtException')?.(new Error('fatal'))).not.toThrow()

    expect(dependencies.log.error).toHaveBeenCalled()
    expect(dependencies.terminate).toHaveBeenCalledWith(1)
  })
})
