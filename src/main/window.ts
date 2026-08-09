import type { BrowserWindowConstructorOptions } from 'electron'

export const createWindowOptions = (preloadPath: string): BrowserWindowConstructorOptions => ({
  width: 1440,
  height: 900,
  minWidth: 1024,
  minHeight: 700,
  useContentSize: true,
  show: false,
  webPreferences: {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    preload: preloadPath
  }
})

export const isAllowedNavigation = (targetUrl: string, rendererUrl: string): boolean => {
  try {
    const target = new URL(targetUrl)
    const renderer = new URL(rendererUrl)

    if (target.protocol === 'file:' || renderer.protocol === 'file:') {
      return (
        target.protocol === 'file:' &&
        renderer.protocol === 'file:' &&
        target.href === renderer.href
      )
    }

    return target.origin === renderer.origin
  } catch {
    return false
  }
}
