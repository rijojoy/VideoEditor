import { constants } from 'node:fs'
import {
  access as accessFile,
  chmod as chmodFile,
  lstat as lstatFile,
  realpath as realpathFile
} from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import ffprobeInstaller from '@ffprobe-installer/ffprobe'

const PLATFORM_BINARIES = Object.freeze({
  'darwin-arm64': 'ffprobe',
  'darwin-x64': 'ffprobe',
  'linux-arm': 'ffprobe',
  'linux-arm64': 'ffprobe',
  'linux-ia32': 'ffprobe',
  'linux-x64': 'ffprobe',
  'win32-ia32': 'ffprobe.exe',
  'win32-x64': 'ffprobe.exe'
})

const getExpectedPackageDirectory = (binaryPath, pathApi) => {
  const packageDirectory = pathApi.dirname(binaryPath)
  const packageName = pathApi.basename(packageDirectory)
  const scopeName = pathApi.basename(pathApi.dirname(packageDirectory))
  const expectedBinary = PLATFORM_BINARIES[packageName]

  if (scopeName !== '@ffprobe-installer' || expectedBinary !== pathApi.basename(binaryPath)) {
    throw new Error('ffprobe path is outside an expected installer package')
  }

  return packageDirectory
}

const isContainedPath = (parentPath, candidatePath, pathApi) => {
  const relativePath = pathApi.relative(parentPath, candidatePath)
  return (
    relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relativePath)
  )
}

export const prepareFfprobeBinary = async ({
  binaryPath,
  platform,
  pathApi,
  lstat,
  realpath,
  chmod,
  access,
  executableMode,
  verifyOnly = false
}) => {
  const normalizedBinaryPath = pathApi.normalize(binaryPath)

  if (!pathApi.isAbsolute(normalizedBinaryPath)) {
    throw new Error('ffprobe installer path must be absolute')
  }

  const packageDirectory = getExpectedPackageDirectory(normalizedBinaryPath, pathApi)
  let fileStat

  try {
    fileStat = await lstat(normalizedBinaryPath)
  } catch {
    throw new Error('ffprobe executable inspection failed')
  }

  if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
    throw new Error('ffprobe path must be a regular non-symlink file')
  }

  let realPaths

  try {
    realPaths = await Promise.all([realpath(packageDirectory), realpath(normalizedBinaryPath)])
  } catch {
    throw new Error('ffprobe executable inspection failed')
  }

  const [realPackageDirectory, realBinaryPath] = realPaths

  if (
    !pathApi.isAbsolute(realPackageDirectory) ||
    !pathApi.isAbsolute(realBinaryPath) ||
    !isContainedPath(realPackageDirectory, realBinaryPath, pathApi)
  ) {
    throw new Error('ffprobe real path escapes its installer package')
  }

  if (platform !== 'win32' && !verifyOnly) {
    try {
      await chmod(realBinaryPath, 0o755)
    } catch {
      throw new Error('ffprobe executable preparation failed')
    }
  }

  try {
    await access(realBinaryPath, executableMode)
  } catch {
    throw new Error('ffprobe executable verification failed')
  }

  return realBinaryPath
}

const run = async () => {
  const verifyOnly = process.argv.includes('--verify')
  await prepareFfprobeBinary({
    binaryPath: ffprobeInstaller.path,
    platform: process.platform,
    pathApi: path,
    lstat: lstatFile,
    realpath: realpathFile,
    chmod: chmodFile,
    access: accessFile,
    executableMode: constants.X_OK,
    verifyOnly
  })
  process.stdout.write(`ffprobe executable ${verifyOnly ? 'verified' : 'prepared'}\n`)
}

const isDirectExecution =
  process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url

if (isDirectExecution) {
  try {
    await run()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown ffprobe preparation failure'
    process.stderr.write(`${message}\n`)
    process.exitCode = 1
  }
}
