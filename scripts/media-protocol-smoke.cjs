const { app, BrowserWindow, net, protocol } = require('electron')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const SESSION_ID = '20000000-0000-4000-8000-000000000002'
const fixturePath = join(process.cwd(), 'tests/fixtures/tiny-video.mp4')
const previewUrl = `media://video/${SESSION_ID}`
const rendererUrl = pathToFileURL(join(process.cwd(), 'out/renderer/index.html')).toString()
const processWatchdog = setTimeout(() => {
  console.error('protocol smoke process timed out')
  app.exit(1)
}, 30_000)
const timeout = (milliseconds, label) =>
  new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error(`${label} timed out`))
    }, milliseconds)
  })
const withTimeout = (promise, label) => Promise.race([promise, timeout(10_000, label)])
const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message)
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: false
    }
  }
])

const run = async () => {
  let cleanupProtocol
  let window
  try {
    const { createMediaProtocolHandler, registerMediaProtocol } =
      await import('../out/main/media-protocol.js')
    await app.whenReady()
    const fixture = await readFile(fixturePath)
    cleanupProtocol = registerMediaProtocol(
      protocol,
      createMediaProtocolHandler({
        resolveSession: (sessionId) => (sessionId === SESSION_ID ? fixturePath : null),
        fetchFile: (url, init) => {
          const headers = new Headers(init.headers)
          headers.delete('range')
          return net.fetch(url, { ...init, headers })
        },
        getFileSize: async () => fixture.byteLength,
        toFileUrl: (canonicalPath) => pathToFileURL(canonicalPath).toString()
      })
    )

    console.log('protocol smoke checking full GET')
    const full = await withTimeout(net.fetch(previewUrl), 'full GET')
    const fullBody = Buffer.from(await withTimeout(full.arrayBuffer(), 'full GET body'))
    assert(full.status === 200, `full GET status ${String(full.status)}`)
    assert(fullBody.equals(fixture), 'full GET body mismatch')
    assert(full.headers.get('content-type') === 'video/mp4', 'full GET MIME mismatch')

    console.log('protocol smoke checking valid range')
    const range = await withTimeout(
      net.fetch(previewUrl, { headers: { range: 'bytes=0-15' } }),
      'valid range'
    )
    const rangeBody = Buffer.from(await withTimeout(range.arrayBuffer(), 'valid range body'))
    assert(range.status === 206, `range status ${String(range.status)}`)
    assert(rangeBody.equals(fixture.subarray(0, 16)), 'range body mismatch')
    assert(
      range.headers.get('content-range') === `bytes 0-15/${String(fixture.byteLength)}`,
      'range content-range mismatch'
    )

    for (const [header, expected] of [
      ['bytes=-4', fixture.subarray(-4)],
      ['bytes=4-', fixture.subarray(4)]
    ]) {
      const response = await withTimeout(
        net.fetch(previewUrl, { headers: { range: header } }),
        `range ${header}`
      )
      assert(response.status === 206, `${header} status ${String(response.status)}`)
      assert(Buffer.from(await response.arrayBuffer()).equals(expected), `${header} body mismatch`)
    }

    const ifRange = await withTimeout(
      net.fetch(previewUrl, { headers: { range: 'bytes=0-3', 'if-range': '"stale"' } }),
      'If-Range'
    )
    assert(ifRange.status === 200, `If-Range status ${String(ifRange.status)}`)
    assert(Buffer.from(await ifRange.arrayBuffer()).equals(fixture), 'If-Range full body mismatch')

    console.log('protocol smoke checking invalid range')
    const invalidRange = await withTimeout(
      net.fetch(previewUrl, {
        headers: { range: `bytes=${String(fixture.byteLength + 100)}-` }
      }),
      'invalid range'
    )
    assert(invalidRange.status === 416, `invalid range status ${String(invalidRange.status)}`)

    console.log('protocol smoke checking HEAD')
    const head = await withTimeout(net.fetch(previewUrl, { method: 'HEAD' }), 'HEAD')
    assert(head.status === 200, `HEAD status ${String(head.status)}`)
    assert(head.body === null, 'HEAD response exposed a body')
    assert(
      head.headers.get('content-length') === String(fixture.byteLength),
      'HEAD content-length mismatch'
    )
    assert(head.headers.get('content-type') === 'video/mp4', 'HEAD MIME mismatch')
    const headRange = await withTimeout(
      net.fetch(previewUrl, { method: 'HEAD', headers: { range: 'bytes=0-15' } }),
      'HEAD Range'
    )
    assert(headRange.status === 206, `HEAD Range status ${String(headRange.status)}`)
    assert(headRange.body === null, 'HEAD Range exposed a body')
    assert(headRange.headers.get('content-length') === '16', 'HEAD Range length mismatch')

    window = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    })
    console.log('protocol smoke checking renderer playback')
    await withTimeout(window.loadURL(rendererUrl), 'renderer load')
    const readiness = await Promise.race([
      window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const video = document.createElement('video')
        video.id = 'protocol-smoke-preview'
        video.muted = true
        video.preload = 'metadata'
        document.body.append(video)
        const timer = setTimeout(() => reject(new Error('metadata timeout')), 10000)
        video.addEventListener('error', () => {
          clearTimeout(timer)
          reject(new Error('video decode failed'))
        }, { once: true })
        video.addEventListener('loadedmetadata', async () => {
          clearTimeout(timer)
          try {
            await video.play()
            resolve({
              duration: video.duration,
              width: video.videoWidth,
              height: video.videoHeight,
              readyState: video.readyState,
              paused: video.paused
            })
          } catch (error) {
            reject(error)
          }
        }, { once: true })
        video.src = ${JSON.stringify(previewUrl)}
      })`),
      timeout(15_000, 'renderer playback')
    ])
    assert(readiness.duration > 0, 'video duration was unavailable')
    assert(readiness.width === 16 && readiness.height === 16, 'video dimensions mismatch')
    assert(readiness.readyState >= 1, 'video metadata was not ready')
    assert(readiness.paused === false, 'video playback did not start')

    console.log(
      `GET=200 RANGE=206 INVALID=416 HEAD_BODY=0 MIME=video/mp4 VIDEO=${String(readiness.width)}x${String(readiness.height)}`
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'protocol smoke failed')
    process.exitCode = 1
  } finally {
    clearTimeout(processWatchdog)
    window?.destroy()
    cleanupProtocol?.()
    app.exit(process.exitCode ?? 0)
  }
}

void run()
