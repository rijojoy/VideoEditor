import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, session } from 'electron'
import log from 'electron-log/main'
import { access, lstat, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { probeVideo, resolveFfprobePath } from '../ffmpeg/index.js'
import {
  MediaImportService,
  MediaSessionRegistry,
  RecentVideoRepository
} from '../services/index.js'
import { createCanonicalPathValidator } from '../services/canonical-path.js'
import {
  createPreloadPath,
  createRendererUrl,
  registerMediaSessionRevocation,
  startDesktopApp,
  type DesktopLifecycleDependencies
} from './lifecycle.js'
import {
  createInitialMediaIpcState,
  createTrustedMediaSenderValidator,
  registerMediaIpc
} from './media-ipc.js'
import {
  createMediaProtocolHandler,
  registerMediaProtocol,
  registerMediaScheme
} from './media-protocol.js'
import { createWindowOptions } from './window.js'

const currentDirectory = fileURLToPath(new URL('.', import.meta.url))
const mediaSessions = new MediaSessionRegistry()
const mediaIpcState = createInitialMediaIpcState()
const mediaCleanups: (() => void)[] = []
const isCanonicalPath = createCanonicalPathValidator(process.platform)
let appWebContents: BrowserWindow['webContents'] | null = null

registerMediaScheme(protocol)

const getProductionRendererUrl = (): string =>
  pathToFileURL(join(currentDirectory, '../renderer/index.html')).toString()

log.initialize()

const dependencies: DesktopLifecycleDependencies<BrowserWindow> = {
  app: {
    isPackaged: app.isPackaged,
    name: app.name,
    getVersion: () => app.getVersion(),
    whenReady: () => app.whenReady(),
    on: (eventName, handler) => {
      if (eventName === 'activate') {
        app.on('activate', handler)
        return
      }
      if (eventName === 'before-quit') {
        app.on('before-quit', handler)
        return
      }

      app.on('window-all-closed', handler)
    },
    quit: () => {
      app.quit()
    }
  },
  browserWindows: {
    getAllWindows: () => BrowserWindow.getAllWindows()
  },
  createWindow: (preloadPath) => {
    const window = new BrowserWindow(createWindowOptions(preloadPath))
    appWebContents = window.webContents
    return window
  },
  env: process.env,
  ipcMain: {
    handle: (channel, listener) => {
      ipcMain.handle(channel, (event, payload) => listener(event, payload))
    },
    removeHandler: (channel) => {
      ipcMain.removeHandler(channel)
    }
  },
  log: {
    info: (message) => {
      log.info(message)
    },
    error: (message, reason) => {
      log.error(message, reason)
    }
  },
  media: {
    initialize: async () => {
      const ffprobePath = await resolveFfprobePath({
        installerPath: ffprobeInstaller.path,
        isPackaged: app.isPackaged,
        pathApi: path,
        lstat,
        realpath,
        access
      })
      const recents = new RecentVideoRepository({
        filePath: join(app.getPath('userData'), 'recent-videos.json'),
        isCanonicalPath
      })
      const media = new MediaImportService({
        probe: (canonicalPath) => probeVideo(canonicalPath, { ffprobePath }),
        sessions: mediaSessions,
        recents,
        logger: {
          info: (message) => {
            log.info(message)
          },
          error: (message) => {
            log.error(message)
          }
        }
      })

      const pendingCleanups: (() => void)[] = []
      try {
        pendingCleanups.push(
          registerMediaProtocol(
            protocol,
            createMediaProtocolHandler({
              resolveSession: (sessionId) => mediaSessions.resolve(sessionId),
              fetchFile: (url, init) => net.fetch(url, init),
              getFileSize: async (canonicalPath) => (await stat(canonicalPath)).size,
              toFileUrl: (canonicalPath) => pathToFileURL(canonicalPath).toString()
            })
          )
        )
        pendingCleanups.push(
          registerMediaIpc(
            {
              dialog: {
                showOpenDialog: (options) =>
                  dialog.showOpenDialog({
                    properties: [...options.properties],
                    filters: options.filters.map((filter) => ({
                      name: filter.name,
                      extensions: [...filter.extensions]
                    }))
                  })
              },
              ipcMain: {
                handle: (channel, listener) => {
                  ipcMain.handle(channel, (event, payload) =>
                    listener(
                      {
                        senderFrame: event.senderFrame,
                        mainFrame: event.sender.mainFrame,
                        sender: event.sender
                      },
                      payload
                    )
                  )
                },
                removeHandler: (channel) => {
                  ipcMain.removeHandler(channel)
                }
              },
              isTrustedSender: (event) =>
                appWebContents !== null &&
                createTrustedMediaSenderValidator(
                  appWebContents,
                  createRendererUrl(app.isPackaged, process.env, getProductionRendererUrl())
                )(event),
              isCanonicalPath,
              media
            },
            mediaIpcState
          )
        )
        mediaCleanups.push(...pendingCleanups)
      } catch (error) {
        for (const cleanup of pendingCleanups.reverse()) {
          try {
            cleanup()
          } catch {
            // Continue rolling back each successful media registration.
          }
        }
        mediaSessions.clear()
        throw error
      }
    },
    teardown: () => {
      for (const cleanup of mediaCleanups.splice(0).reverse()) {
        try {
          cleanup()
        } catch {
          // Continue tearing down every media registration.
        }
      }
      mediaSessions.clear()
    },
    clearSessions: () => {
      mediaSessions.clear()
    },
    attachSessionRevocation: (window) => {
      registerMediaSessionRevocation(
        {
          onNavigation: (handler) => {
            window.webContents.on(
              'did-start-navigation',
              (_event, _url, _isInPlace, isMainFrame) => {
                handler(isMainFrame)
              }
            )
          },
          onRenderProcessGone: (handler) => {
            window.webContents.on('render-process-gone', handler)
          }
        },
        () => {
          mediaSessions.clear()
        }
      )
    }
  },
  paths: {
    preloadPath: createPreloadPath(currentDirectory),
    productionRendererUrl: getProductionRendererUrl()
  },
  platform: process,
  session: {
    setPermissionCheckHandler: (handler) => {
      session.defaultSession.setPermissionCheckHandler(handler)
    },
    setPermissionRequestHandler: (handler) => {
      session.defaultSession.setPermissionRequestHandler(handler)
    }
  },
  process: {
    on: (eventName, handler) => {
      process.on(eventName, handler)
    },
    off: (eventName, handler) => {
      process.off(eventName, handler)
    }
  },
  terminate: (exitCode) => {
    app.exit(exitCode)
  }
}

void startDesktopApp(dependencies)
