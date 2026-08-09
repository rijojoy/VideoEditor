import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { allowExpectedConsoleError } from '../test/setup'
import { AppErrorBoundary } from './app-error-boundary'

const BrokenChild = () => {
  throw new Error('Renderer test failure')
}

describe('AppErrorBoundary', () => {
  it('announces and focuses the recovery view after a renderer failure', () => {
    allowExpectedConsoleError(/Renderer test failure/u)
    render(
      <AppErrorBoundary>
        <BrokenChild />
      </AppErrorBoundary>
    )

    const recoveryView = screen.getByRole('alert')

    expect(recoveryView).toHaveAccessibleName('The editor could not continue')
    expect(recoveryView).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Reload application' })).toBeEnabled()
  })
})
