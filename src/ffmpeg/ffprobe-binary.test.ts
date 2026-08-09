import { constants } from 'node:fs'
import {
  access as accessFile,
  lstat as lstatFile,
  realpath as realpathFile
} from 'node:fs/promises'
import path, { posix, win32 } from 'node:path'

import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { describe, expect, it, vi } from 'vitest'

import {
  resolveFfprobePath,
  type FfprobeFileStat,
  type FfprobePathApi,
  type FfprobePathInput
} from './ffprobe-binary.js'

const regularFile: FfprobeFileStat = {
  isFile: () => true,
  isSymbolicLink: () => false
}

const createInput = (
  installerPath: string,
  pathApi: FfprobePathApi = posix,
  overrides: Partial<FfprobePathInput> = {}
): FfprobePathInput => ({
  installerPath,
  isPackaged: false,
  pathApi,
  lstat: vi.fn().mockResolvedValue(regularFile),
  realpath: vi
    .fn<(path: string) => Promise<string>>()
    .mockImplementation((path) => Promise.resolve(path)),
  access: vi.fn<(path: string, mode: number) => Promise<void>>().mockResolvedValue(),
  ...overrides
})

describe('resolveFfprobePath', () => {
  it('returns an executable regular POSIX installer file in development', async () => {
    const installerPath = '/opt/video-editor/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const input = createInput(installerPath)

    await expect(resolveFfprobePath(input)).resolves.toBe(installerPath)
    expect(input.lstat).toHaveBeenCalledExactlyOnceWith(installerPath)
    expect(input.access).toHaveBeenCalledExactlyOnceWith(installerPath, constants.X_OK)
  })

  it('rewrites exactly one app.asar segment in packaged mode', async () => {
    const installerPath =
      '/Applications/VideoEditor.app/Contents/Resources/app.asar/node_modules/@ffprobe-installer/darwin-arm64/ffprobe'
    const expectedPath =
      '/Applications/VideoEditor.app/Contents/Resources/app.asar.unpacked/node_modules/@ffprobe-installer/darwin-arm64/ffprobe'

    await expect(
      resolveFfprobePath(createInput(installerPath, posix, { isPackaged: true }))
    ).resolves.toBe(expectedPath)
  })

  it('supports Windows drive paths and ffprobe.exe', async () => {
    const installerPath =
      'C:\\Program Files\\VideoEditor\\resources\\app.asar\\node_modules\\@ffprobe-installer\\win32-x64\\ffprobe.exe'
    const expectedPath =
      'C:\\Program Files\\VideoEditor\\resources\\app.asar.unpacked\\node_modules\\@ffprobe-installer\\win32-x64\\ffprobe.exe'

    await expect(
      resolveFfprobePath(createInput(installerPath, win32, { isPackaged: true }))
    ).resolves.toBe(expectedPath)
  })

  it('rejects packaged paths without an app.asar segment', async () => {
    const installerPath =
      '/Applications/VideoEditor.app/Contents/Resources/node_modules/@ffprobe-installer/darwin-arm64/ffprobe'

    await expect(
      resolveFfprobePath(createInput(installerPath, posix, { isPackaged: true }))
    ).rejects.toThrow('packaged ffprobe path must contain exactly one app.asar segment')
  })

  it('rejects packaged paths with multiple app.asar segments', async () => {
    const installerPath =
      '/Applications/app.asar/Contents/Resources/app.asar/node_modules/@ffprobe-installer/darwin-arm64/ffprobe'

    await expect(
      resolveFfprobePath(createInput(installerPath, posix, { isPackaged: true }))
    ).rejects.toThrow('packaged ffprobe path must contain exactly one app.asar segment')
  })

  it('rejects relative installer paths without checking access', async () => {
    const input = createInput('node_modules/@ffprobe-installer/linux-x64/ffprobe')

    await expect(resolveFfprobePath(input)).rejects.toThrow(
      'ffprobe installer path must be absolute'
    )
    expect(input.access).not.toHaveBeenCalled()
  })

  it('rejects directories', async () => {
    const installerPath = '/opt/video-editor/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const lstat = vi.fn().mockResolvedValue({
      isFile: () => false,
      isSymbolicLink: () => false
    })

    await expect(resolveFfprobePath(createInput(installerPath, posix, { lstat }))).rejects.toThrow(
      'ffprobe path must be a regular non-symlink file'
    )
  })

  it('rejects symbolic links', async () => {
    const installerPath = '/opt/video-editor/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const lstat = vi.fn().mockResolvedValue({
      isFile: () => true,
      isSymbolicLink: () => true
    })

    await expect(resolveFfprobePath(createInput(installerPath, posix, { lstat }))).rejects.toThrow(
      'ffprobe path must be a regular non-symlink file'
    )
  })

  it('rejects unexpected platform packages', async () => {
    const installerPath =
      '/opt/video-editor/node_modules/@ffprobe-installer/untrusted-platform/ffprobe'

    await expect(resolveFfprobePath(createInput(installerPath))).rejects.toThrow(
      'ffprobe path is outside an expected installer package'
    )
  })

  it('rejects real paths that escape the expected platform package', async () => {
    const installerPath = '/opt/video-editor/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const packageDirectory = posix.dirname(installerPath)
    const realpath = vi
      .fn<(path: string) => Promise<string>>()
      .mockImplementation((path) =>
        Promise.resolve(path === packageDirectory ? packageDirectory : '/tmp/escaped/ffprobe')
      )

    await expect(
      resolveFfprobePath(createInput(installerPath, posix, { realpath }))
    ).rejects.toThrow('ffprobe real path escapes its installer package')
  })

  it('rejects paths that are not executable', async () => {
    const access = vi
      .fn<(path: string, mode: number) => Promise<void>>()
      .mockRejectedValue(new Error('permission denied'))
    const installerPath = '/opt/video-editor/node_modules/@ffprobe-installer/linux-x64/ffprobe'

    await expect(resolveFfprobePath(createInput(installerPath, posix, { access }))).rejects.toThrow(
      'ffprobe executable is unavailable'
    )
  })

  it('validates the real installed binary', async () => {
    const installedPath = ffprobeInstaller.path
    const installedStat = await lstatFile(installedPath)
    const realInstalledPath = await realpathFile(installedPath)

    expect(installedStat.isFile()).toBe(true)
    expect(installedStat.isSymbolicLink()).toBe(false)
    await expect(
      resolveFfprobePath({
        installerPath: installedPath,
        isPackaged: false,
        pathApi: path,
        lstat: lstatFile,
        realpath: realpathFile,
        access: accessFile
      })
    ).resolves.toBe(realInstalledPath)
  })
})
