const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const projectRoot = join(__dirname, '..')
const fixturePath = join(projectRoot, 'tests/fixtures/tiny-video.mp4')

if (process.versions.electron === undefined) {
  const electronPath = require('electron')
  const childEnvironment = { ...process.env }
  delete childEnvironment.ELECTRON_RUN_AS_NODE

  const child = spawn(electronPath, [__filename], {
    env: childEnvironment,
    stdio: 'inherit'
  })

  child.once('error', (error) => {
    console.error('Could not start Electron bridge smoke.', error)
    process.exitCode = 1
  })
  child.once('exit', (code, signal) => {
    if (signal !== null) {
      console.error(`Electron bridge smoke terminated by ${signal}.`)
      process.exitCode = 1
      return
    }

    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  const appInfoChannel = 'app:get-info'
  const mediaDropChannel = 'media:drop'

  const runSmoke = async () => {
    const timeout = setTimeout(() => {
      console.error('Electron bridge smoke timed out.')
      app.exit(1)
    }, 15_000)
    let smokeWindow
    let genuineDropPayload

    try {
      await app.whenReady()
      const { createInitialLifecycleState, registerAppInfoIpc } = await import(
        pathToFileURL(join(projectRoot, 'out/main/lifecycle.js')).href
      )
      const { createWindowOptions } = await import(
        pathToFileURL(join(projectRoot, 'out/main/window.js')).href
      )
      const expectedAppInfo = {
        name: app.name,
        version: app.getVersion(),
        platform: process.platform
      }

      registerAppInfoIpc(
        {
          app: {
            name: app.name,
            getVersion: () => app.getVersion()
          },
          ipcMain: {
            handle: (channel, listener) => {
              ipcMain.handle(channel, listener)
            }
          },
          platform: process
        },
        createInitialLifecycleState()
      )
      ipcMain.handle(mediaDropChannel, (_event, payload) => {
        genuineDropPayload = payload
        return {
          ok: false,
          error: { code: 'unsupported-file', message: 'ignored by parser' }
        }
      })

      const windowOptions = createWindowOptions(join(projectRoot, 'out/preload/index.cjs'))
      smokeWindow = new BrowserWindow({
        ...windowOptions,
        width: windowOptions.minWidth,
        height: windowOptions.minHeight,
        show: false
      })

      const contentBounds = smokeWindow.getContentBounds()
      assert.ok(
        contentBounds.width >= windowOptions.minWidth,
        `content width ${contentBounds.width} is below ${windowOptions.minWidth}`
      )
      assert.ok(
        contentBounds.height >= windowOptions.minHeight,
        `content height ${contentBounds.height} is below ${windowOptions.minHeight}`
      )

      const webPreferences = smokeWindow.webContents.getLastWebPreferences()
      assert.equal(webPreferences.contextIsolation, true)
      assert.equal(webPreferences.sandbox, true)
      assert.equal(webPreferences.nodeIntegration, false)

      await smokeWindow.loadURL(pathToFileURL(join(projectRoot, 'out/renderer/index.html')).href)

      const viewport = await smokeWindow.webContents.executeJavaScript(`({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight
      })`)
      assert.ok(viewport.innerWidth >= 1024, `renderer width ${viewport.innerWidth} is below 1024`)
      assert.ok(viewport.innerHeight >= 700, `renderer height ${viewport.innerHeight} is below 700`)
      assert.ok(viewport.scrollWidth >= 1024, 'renderer scroll fallback lost its minimum width')
      assert.ok(viewport.scrollHeight >= 700, 'renderer scroll fallback lost its minimum height')

      const getAppInfoType = await smokeWindow.webContents.executeJavaScript(
        'typeof window.desktopApi?.getAppInfo'
      )
      assert.equal(getAppInfoType, 'function')

      const appInfo = await smokeWindow.webContents.executeJavaScript(
        'window.desktopApi.getAppInfo()'
      )
      assert.deepEqual(appInfo, expectedAppInfo)

      await smokeWindow.webContents.executeJavaScript(`
        const input = document.createElement('input')
        input.type = 'file'
        input.id = 'bridge-smoke-file'
        document.body.append(input)
      `)
      smokeWindow.webContents.debugger.attach('1.3')
      const documentNode = await smokeWindow.webContents.debugger.sendCommand('DOM.getDocument')
      const inputNode = await smokeWindow.webContents.debugger.sendCommand('DOM.querySelector', {
        nodeId: documentNode.root.nodeId,
        selector: '#bridge-smoke-file'
      })
      await smokeWindow.webContents.debugger.sendCommand('DOM.setFileInputFiles', {
        files: [fixturePath],
        nodeId: inputNode.nodeId
      })
      const genuineResult = await smokeWindow.webContents.executeJavaScript(
        'window.desktopApi.importDroppedFile(document.querySelector("#bridge-smoke-file").files[0])'
      )
      assert.equal(genuineResult.error.code, 'unsupported-file')
      assert.deepEqual(genuineDropPayload, { trustedPath: fixturePath })

      genuineDropPayload = undefined
      const syntheticResult = await smokeWindow.webContents.executeJavaScript(
        'window.desktopApi.importDroppedFile(new File(["video"], "synthetic.mp4", { type: "video/mp4" }))'
      )
      assert.equal(syntheticResult.error.code, 'unsupported-file')
      assert.equal(genuineDropPayload, undefined)

      console.log(
        `Electron smoke passed: sandbox=${String(webPreferences.sandbox)}, contextIsolation=${String(
          webPreferences.contextIsolation
        )}, viewport=${String(viewport.innerWidth)}x${String(
          viewport.innerHeight
        )}, getAppInfo=${getAppInfoType}, platform=${appInfo.platform}`
      )
    } finally {
      clearTimeout(timeout)
      ipcMain.removeHandler(appInfoChannel)
      ipcMain.removeHandler(mediaDropChannel)
      if (smokeWindow?.webContents.debugger.isAttached() === true) {
        smokeWindow.webContents.debugger.detach()
      }
      smokeWindow?.destroy()
    }
  }

  runSmoke().then(
    () => {
      app.exit(0)
    },
    (error) => {
      console.error('Bridge smoke failed.', error)
      app.exit(1)
    }
  )
}
