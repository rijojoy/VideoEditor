import { constants } from 'node:fs'
import {
  access as accessFile,
  chmod as chmodFile,
  lstat as lstatFile,
  mkdir,
  mkdtemp,
  realpath as realpathFile,
  rm,
  writeFile
} from 'node:fs/promises'
import path, { join, posix, win32 } from 'node:path'
import process from 'node:process'
import { tmpdir } from 'node:os'

import { describe, expect, it, vi } from 'vitest'

import {
  prepareFfprobeBinary,
  type FfprobePostinstallFileStat,
  type FfprobePostinstallPathApi,
  type PrepareFfprobeBinaryInput
} from '../../scripts/ffprobe-postinstall.mjs'

const regularFile: FfprobePostinstallFileStat = {
  isFile: () => true,
  isSymbolicLink: () => false
}

const createInput = (
  binaryPath: string,
  pathApi: FfprobePostinstallPathApi = posix,
  overrides: Partial<PrepareFfprobeBinaryInput> = {}
): PrepareFfprobeBinaryInput => ({
  binaryPath,
  platform: 'linux',
  pathApi,
  lstat: vi.fn().mockResolvedValue(regularFile),
  realpath: vi
    .fn<(path: string) => Promise<string>>()
    .mockImplementation((path) => Promise.resolve(path)),
  chmod: vi.fn<(path: string, mode: number) => Promise<void>>().mockResolvedValue(),
  access: vi.fn<(path: string, mode: number) => Promise<void>>().mockResolvedValue(),
  executableMode: constants.X_OK,
  ...overrides
})

describe('prepareFfprobeBinary', () => {
  it.skipIf(process.platform === 'win32')(
    'prepares a real regular file in a recognized Unix platform package',
    async () => {
      const temporaryRoot = await mkdtemp(join(tmpdir(), 'ffprobe-postinstall-'))
      const packageDirectory = join(
        temporaryRoot,
        'node_modules',
        '@ffprobe-installer',
        'linux-x64'
      )
      const binaryPath = join(packageDirectory, 'ffprobe')

      try {
        await mkdir(packageDirectory, { recursive: true })
        await writeFile(binaryPath, '#!/bin/sh\n', { mode: 0o644 })
        await chmodFile(binaryPath, 0o644)

        expect((await lstatFile(binaryPath)).mode & 0o777).toBe(0o644)

        await expect(
          prepareFfprobeBinary({
            binaryPath,
            platform: 'linux',
            pathApi: path,
            lstat: lstatFile,
            realpath: realpathFile,
            chmod: chmodFile,
            access: accessFile,
            executableMode: constants.X_OK
          })
        ).resolves.toBe(await realpathFile(binaryPath))

        expect((await lstatFile(binaryPath)).mode & 0o777).toBe(0o755)
        await expect(accessFile(binaryPath, constants.X_OK)).resolves.toBeUndefined()
      } finally {
        await rm(temporaryRoot, { recursive: true, force: true })
      }
    }
  )

  it('chmods the selected Unix binary to 0755 before verifying execution', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const input = createInput(binaryPath)

    await expect(prepareFfprobeBinary(input)).resolves.toBe(binaryPath)
    expect(input.chmod).toHaveBeenCalledExactlyOnceWith(binaryPath, 0o755)
    expect(input.access).toHaveBeenCalledExactlyOnceWith(binaryPath, constants.X_OK)
    expect(vi.mocked(input.chmod).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(input.access).mock.invocationCallOrder[0] ?? 0
    )
  })

  it('does not chmod the selected Windows ffprobe.exe', async () => {
    const binaryPath = 'C:\\workspace\\node_modules\\@ffprobe-installer\\win32-x64\\ffprobe.exe'
    const input = createInput(binaryPath, win32, { platform: 'win32' })

    await expect(prepareFfprobeBinary(input)).resolves.toBe(binaryPath)
    expect(input.chmod).not.toHaveBeenCalled()
    expect(input.access).toHaveBeenCalledExactlyOnceWith(binaryPath, constants.X_OK)
  })

  it('does not chmod in verification-only mode', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const input = createInput(binaryPath, posix, { verifyOnly: true })

    await expect(prepareFfprobeBinary(input)).resolves.toBe(binaryPath)
    expect(input.chmod).not.toHaveBeenCalled()
    expect(input.access).toHaveBeenCalledExactlyOnceWith(binaryPath, constants.X_OK)
  })

  it('rejects relative paths before filesystem access', async () => {
    const input = createInput('node_modules/@ffprobe-installer/linux-x64/ffprobe')

    await expect(prepareFfprobeBinary(input)).rejects.toThrow(
      'ffprobe installer path must be absolute'
    )
    expect(input.lstat).not.toHaveBeenCalled()
  })

  it('rejects real paths that escape the selected platform package', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const packageDirectory = posix.dirname(binaryPath)
    const realpath = vi
      .fn<(path: string) => Promise<string>>()
      .mockImplementation((path) =>
        Promise.resolve(path === packageDirectory ? packageDirectory : '/tmp/escaped/ffprobe')
      )

    await expect(
      prepareFfprobeBinary(createInput(binaryPath, posix, { realpath }))
    ).rejects.toThrow('ffprobe real path escapes its installer package')
  })

  it('rejects symbolic links', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const lstat = vi.fn().mockResolvedValue({
      isFile: () => true,
      isSymbolicLink: () => true
    })

    await expect(prepareFfprobeBinary(createInput(binaryPath, posix, { lstat }))).rejects.toThrow(
      'ffprobe path must be a regular non-symlink file'
    )
  })

  it('rejects directories', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const lstat = vi.fn().mockResolvedValue({
      isFile: () => false,
      isSymbolicLink: () => false
    })

    await expect(prepareFfprobeBinary(createInput(binaryPath, posix, { lstat }))).rejects.toThrow(
      'ffprobe path must be a regular non-symlink file'
    )
  })

  it('rejects a Unix binary that remains non-executable after chmod', async () => {
    const binaryPath = '/workspace/node_modules/@ffprobe-installer/linux-x64/ffprobe'
    const access = vi
      .fn<(path: string, mode: number) => Promise<void>>()
      .mockRejectedValue(new Error('permission denied'))

    await expect(prepareFfprobeBinary(createInput(binaryPath, posix, { access }))).rejects.toThrow(
      'ffprobe executable verification failed'
    )
  })
})
