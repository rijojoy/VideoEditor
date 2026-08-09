import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createSanitizedEnvironment, createCliArgv, resolveElectronViteCli, run, runMain } =
  require('../../scripts/dev-launcher.cjs') as {
    createSanitizedEnvironment: (environment: NodeJS.ProcessEnv) => NodeJS.ProcessEnv
    createCliArgv: (executable: string, cliPath: string, forwardedArguments: string[]) => string[]
    resolveElectronViteCli: (
      packagePath: string,
      packageMetadata: { bin?: string | Record<string, string> }
    ) => string
    run: (options: {
      processObject: {
        argv: string[]
        env: NodeJS.ProcessEnv
        execPath: string
      }
      packagePath: string
      packageMetadata: { bin: Record<string, string> }
      importCli: (specifier: string) => Promise<unknown>
    }) => Promise<void>
    runMain: (options: {
      processObject: { exitCode?: number }
      reportError: (message: string, error: unknown) => void
      runLauncher: () => Promise<void>
    }) => Promise<void>
  }

describe('development launcher environment', () => {
  it('removes every case variant of inherited Electron Node mode', () => {
    const inheritedEnvironment = {
      ELECTRON_RUN_AS_NODE: '1',
      electron_run_as_node: 'lowercase',
      Electron_Run_As_Node: 'mixed-case',
      PATH: '/project/bin',
      PROJECT_SETTING: 'preserved'
    }

    const sanitizedEnvironment = createSanitizedEnvironment(inheritedEnvironment)

    expect(sanitizedEnvironment).toEqual({
      PATH: '/project/bin',
      PROJECT_SETTING: 'preserved'
    })
  })

  it('does not mutate the inherited environment', () => {
    const inheritedEnvironment = {
      ELECTRON_RUN_AS_NODE: '1',
      PATH: '/project/bin'
    }

    createSanitizedEnvironment(inheritedEnvironment)

    expect(inheritedEnvironment).toEqual({
      ELECTRON_RUN_AS_NODE: '1',
      PATH: '/project/bin'
    })
  })
})

describe('development CLI setup', () => {
  it('resolves the executable declared by electron-vite package metadata', () => {
    const packagePath = join('/project', 'node_modules', 'electron-vite', 'package.json')

    expect(
      resolveElectronViteCli(packagePath, {
        bin: {
          'electron-vite': 'bin/electron-vite.js'
        }
      })
    ).toBe(join('/project', 'node_modules', 'electron-vite', 'bin', 'electron-vite.js'))
  })

  it('builds Node argv for dev and forwards every package-script argument', () => {
    expect(
      createCliArgv('/runtime/node', '/project/electron-vite.js', [
        '--host',
        '127.0.0.1',
        '--inspect'
      ])
    ).toEqual([
      '/runtime/node',
      '/project/electron-vite.js',
      'dev',
      '--host',
      '127.0.0.1',
      '--inspect'
    ])
  })

  it('sanitizes the live environment before importing the CLI in-process', async () => {
    const processObject = {
      argv: ['/runtime/node', '/project/dev-launcher.cjs', '--inspect'],
      env: {
        Electron_Run_As_Node: '1',
        PROJECT_SETTING: 'preserved'
      },
      execPath: '/runtime/node'
    }
    const cliPath = join('/project', 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
    const importCli = vi.fn(() => {
      expect(processObject.env).toEqual({ PROJECT_SETTING: 'preserved' })
      expect(processObject.argv).toEqual(['/runtime/node', cliPath, 'dev', '--inspect'])
      return Promise.resolve({})
    })

    await run({
      processObject,
      packagePath: join('/project', 'node_modules', 'electron-vite', 'package.json'),
      packageMetadata: {
        bin: {
          'electron-vite': 'bin/electron-vite.js'
        }
      },
      importCli
    })

    expect(importCli).toHaveBeenCalledOnce()
    expect(importCli).toHaveBeenCalledWith(pathToFileURL(cliPath).href)
  })

  it('sets a non-zero exit code when CLI import fails', async () => {
    const importError = new Error('CLI import failed')
    const processObject: { exitCode?: number } = {}
    const reportError = vi.fn()

    await runMain({
      processObject,
      reportError,
      runLauncher: () => Promise.reject(importError)
    })

    expect(processObject.exitCode).toBe(1)
    expect(reportError).toHaveBeenCalledWith('Could not start electron-vite.', importError)
  })
})
