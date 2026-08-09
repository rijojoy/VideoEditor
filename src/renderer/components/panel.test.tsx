import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Panel } from './panel'

describe('Panel', () => {
  it('activates when clicked', () => {
    const onActivate = vi.fn()

    render(
      <Panel title="Media" isActive={false} onActivate={onActivate}>
        Panel content
      </Panel>
    )

    fireEvent.click(screen.getByRole('region', { name: 'Media' }))

    expect(onActivate).toHaveBeenCalledOnce()
  })

  it('activates when focused', () => {
    const onActivate = vi.fn()

    render(
      <Panel title="Timeline" isActive={false} onActivate={onActivate}>
        Panel content
      </Panel>
    )

    fireEvent.focus(screen.getByRole('region', { name: 'Timeline' }))

    expect(onActivate).toHaveBeenCalledOnce()
  })

  it('exposes active semantics and a visible non-color indicator', () => {
    render(
      <Panel title="Video preview" isActive onActivate={() => undefined}>
        Panel content
      </Panel>
    )

    const panel = screen.getByRole('region', { name: 'Video preview' })

    expect(panel).toHaveAttribute('aria-current', 'true')
    expect(screen.getByText('Active')).toBeVisible()
  })
})
