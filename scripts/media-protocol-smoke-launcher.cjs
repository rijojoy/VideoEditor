const { spawn, spawnSync } = require('node:child_process')
const { join } = require('node:path')

const electronExecutable = require('electron')
const { createSanitizedEnvironment } = require('./dev-launcher.cjs')
const successMarker = 'GET=200 RANGE=206 INVALID=416 HEAD_BODY=0 MIME=video/mp4 VIDEO=16x16'

const child = spawn(electronExecutable, [join(__dirname, 'media-protocol-smoke.cjs')], {
  env: createSanitizedEnvironment(process.env),
  stdio: ['ignore', 'pipe', 'pipe']
})
let stdout = ''
const killProcessTree = (signal) => {
  if (child.pid === undefined) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])
    return
  }
  const descendants = spawnSync('pgrep', ['-P', String(child.pid)], {
    encoding: 'utf8'
  })
    .stdout.trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map(Number)
  for (const pid of descendants.reverse()) {
    try {
      process.kill(pid, signal)
    } catch {
      // A descendant may already have exited.
    }
  }
  try {
    child.kill(signal)
  } catch {
    // The process tree may already have exited.
  }
}
const watchdog = setTimeout(() => {
  console.error('Protocol smoke launcher timed out.')
  killProcessTree('SIGTERM')
  setTimeout(() => killProcessTree('SIGKILL'), 2_000).unref()
  process.exitCode = 1
}, 40_000)

child.stdout.on('data', (chunk) => {
  const text = chunk.toString()
  stdout += text
  process.stdout.write(text)
})
child.stderr.pipe(process.stderr)

child.once('error', (error) => {
  console.error('Protocol smoke could not start.', error)
  process.exitCode = 1
})
child.once('exit', (code, signal) => {
  clearTimeout(watchdog)
  const markerCount = stdout.split(/\r?\n/u).filter((line) => line === successMarker).length
  if (signal !== null || code !== 0 || markerCount !== 1) {
    console.error(
      `Protocol smoke failed: code=${String(code)} signal=${String(signal)} markers=${String(markerCount)}.`
    )
  }
  process.exitCode = signal === null && code === 0 && markerCount === 1 ? 0 : 1
})
