export type CanonicalPathValidator = (path: string) => boolean

export const isPosixAbsolutePath: CanonicalPathValidator = (path) =>
  path.startsWith('/') && !path.includes('\0')

export const isWindowsAbsolutePath: CanonicalPathValidator = (path) => {
  if (path.includes('\0')) {
    return false
  }
  const driveQualified = /^[A-Za-z]:[\\/]/u.test(path)
  const uncQualified = /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+(?:[\\/].*)?$/u.test(path)
  return driveQualified || uncQualified
}

export const createCanonicalPathValidator = (platform: NodeJS.Platform): CanonicalPathValidator =>
  platform === 'win32' ? isWindowsAbsolutePath : isPosixAbsolutePath
