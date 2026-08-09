import { constants } from 'node:fs'

export interface FfprobeFileStat {
  isFile(): boolean
  isSymbolicLink(): boolean
}

export interface FfprobePathApi {
  readonly sep: string
  basename(path: string): string
  dirname(path: string): string
  isAbsolute(path: string): boolean
  normalize(path: string): string
  relative(from: string, to: string): string
}

export interface FfprobePathInput {
  readonly installerPath: string
  readonly isPackaged: boolean
  readonly pathApi: FfprobePathApi
  readonly lstat: (path: string) => Promise<FfprobeFileStat>
  readonly realpath: (path: string) => Promise<string>
  readonly access: (path: string, mode: number) => Promise<void>
}

const PLATFORM_BINARIES: Readonly<Record<string, string>> = {
  'darwin-arm64': 'ffprobe',
  'darwin-x64': 'ffprobe',
  'linux-arm': 'ffprobe',
  'linux-arm64': 'ffprobe',
  'linux-ia32': 'ffprobe',
  'linux-x64': 'ffprobe',
  'win32-ia32': 'ffprobe.exe',
  'win32-x64': 'ffprobe.exe'
}

const rewritePackagedPath = (installerPath: string, pathApi: FfprobePathApi): string => {
  const segments = installerPath.split(pathApi.sep)
  const asarIndexes = segments.flatMap((segment, index) => (segment === 'app.asar' ? [index] : []))
  const asarIndex = asarIndexes[0]

  if (asarIndexes.length !== 1 || asarIndex === undefined) {
    throw new Error('packaged ffprobe path must contain exactly one app.asar segment')
  }

  segments[asarIndex] = 'app.asar.unpacked'
  return segments.join(pathApi.sep)
}

const getExpectedPackageDirectory = (binaryPath: string, pathApi: FfprobePathApi): string => {
  const packageDirectory = pathApi.dirname(binaryPath)
  const packageName = pathApi.basename(packageDirectory)
  const scopeName = pathApi.basename(pathApi.dirname(packageDirectory))
  const expectedBinary = PLATFORM_BINARIES[packageName]

  if (scopeName !== '@ffprobe-installer' || expectedBinary !== pathApi.basename(binaryPath)) {
    throw new Error('ffprobe path is outside an expected installer package')
  }

  return packageDirectory
}

const isContainedPath = (
  parentPath: string,
  candidatePath: string,
  pathApi: FfprobePathApi
): boolean => {
  const relativePath = pathApi.relative(parentPath, candidatePath)
  return (
    relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relativePath)
  )
}

export const resolveFfprobePath = async ({
  installerPath,
  isPackaged,
  pathApi,
  lstat,
  realpath,
  access
}: FfprobePathInput): Promise<string> => {
  const normalizedInstallerPath = pathApi.normalize(installerPath)

  if (!pathApi.isAbsolute(normalizedInstallerPath)) {
    throw new Error('ffprobe installer path must be absolute')
  }

  const resolvedPath = isPackaged
    ? rewritePackagedPath(normalizedInstallerPath, pathApi)
    : normalizedInstallerPath
  const packageDirectory = getExpectedPackageDirectory(resolvedPath, pathApi)

  let fileStat: FfprobeFileStat

  try {
    fileStat = await lstat(resolvedPath)
  } catch {
    throw new Error('ffprobe executable is unavailable')
  }

  if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
    throw new Error('ffprobe path must be a regular non-symlink file')
  }

  let realPaths: readonly [string, string]

  try {
    realPaths = await Promise.all([realpath(packageDirectory), realpath(resolvedPath)])
  } catch {
    throw new Error('ffprobe executable is unavailable')
  }

  const [realPackageDirectory, realBinaryPath] = realPaths

  if (
    !pathApi.isAbsolute(realPackageDirectory) ||
    !pathApi.isAbsolute(realBinaryPath) ||
    !isContainedPath(realPackageDirectory, realBinaryPath, pathApi)
  ) {
    throw new Error('ffprobe real path escapes its installer package')
  }

  try {
    await access(realBinaryPath, constants.X_OK)
  } catch {
    throw new Error('ffprobe executable is unavailable')
  }

  return realBinaryPath
}
