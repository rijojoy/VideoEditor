import { describe, expect, it } from 'vitest'

import {
  createCanonicalPathValidator,
  isPosixAbsolutePath,
  isWindowsAbsolutePath
} from './canonical-path.js'

describe('canonical path validation', () => {
  it.each(['/video.mp4', '/private/media/video.mp4'])(
    'accepts POSIX absolute paths: %s',
    (path) => {
      expect(isPosixAbsolutePath(path)).toBe(true)
    }
  )

  it.each([
    'C:\\media\\video.mp4',
    'D:/media/video.mp4',
    '\\\\server\\share\\video.mp4',
    '//server/share/video.mp4'
  ])('accepts drive-qualified and UNC Windows paths: %s', (path) => {
    expect(isWindowsAbsolutePath(path)).toBe(true)
  })

  it.each([
    'relative/video.mp4',
    'C:relative.mp4',
    '\\current-drive-rooted.mp4',
    '..\\video.mp4',
    '\\\\server',
    '//server'
  ])('rejects ambiguous or relative paths: %s', (path) => {
    expect(isWindowsAbsolutePath(path)).toBe(false)
  })

  it('creates platform-specific validators', () => {
    expect(createCanonicalPathValidator('linux')('/video.mp4')).toBe(true)
    expect(createCanonicalPathValidator('win32')('C:\\video.mp4')).toBe(true)
    expect(createCanonicalPathValidator('win32')('/video.mp4')).toBe(false)
  })
})
