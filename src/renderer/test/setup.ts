import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import { useMediaStore } from '../store/media-store'
import { useUiStore } from '../store/ui-store'
import { createConsoleGuard } from './console-guard'

const consoleGuard = createConsoleGuard()
let restoreConsoleSpies: (() => void) | undefined

export const allowExpectedConsoleError = (pattern: RegExp): void => {
  consoleGuard.allow('error', pattern)
}

export const allowExpectedConsoleWarning = (pattern: RegExp): void => {
  consoleGuard.allow('warn', pattern)
}

beforeEach(() => {
  consoleGuard.reset()
  const errorSpy = vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => {
    consoleGuard.capture('error', values)
  })
  const warningSpy = vi.spyOn(console, 'warn').mockImplementation((...values: unknown[]) => {
    consoleGuard.capture('warn', values)
  })
  restoreConsoleSpies = () => {
    errorSpy.mockRestore()
    warningSpy.mockRestore()
  }
  useMediaStore.setState(useMediaStore.getInitialState(), true)
  useUiStore.setState(useUiStore.getInitialState(), true)
})

afterEach(() => {
  try {
    cleanup()
    consoleGuard.verify()
  } finally {
    restoreConsoleSpies?.()
    restoreConsoleSpies = undefined
  }
})
