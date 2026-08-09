import { describe, expect, it } from 'vitest'

import { createConsoleGuard } from './console-guard'

describe('createConsoleGuard', () => {
  it('fails with captured unexpected errors and warnings', () => {
    const guard = createConsoleGuard()

    guard.capture('error', ['An update was not wrapped in act(...)'])
    guard.capture('warn', ['Unexpected warning'])

    expect(() => {
      guard.verify()
    }).toThrow(
      /console\.error: An update was not wrapped in act.*console\.warn: Unexpected warning/su
    )
  })

  it('allows explicitly matched expected errors', () => {
    const guard = createConsoleGuard()
    guard.allow('error', /expected renderer failure/u)

    guard.capture('error', [new Error('expected renderer failure')])

    expect(() => {
      guard.verify()
    }).not.toThrow()
  })

  it('fails when an expected console message never occurs', () => {
    const guard = createConsoleGuard()
    guard.allow('error', /expected renderer failure/u)

    expect(() => {
      guard.verify()
    }).toThrow(/Expected console\.error/u)
  })

  it('does not let an expected error allowance hide other errors', () => {
    const guard = createConsoleGuard()
    guard.allow('error', /expected renderer failure/u)

    guard.capture('error', ['different failure'])

    expect(() => {
      guard.verify()
    }).toThrow(/console\.error: different failure/u)
  })
})
