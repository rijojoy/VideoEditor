import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EmptyState } from './empty-state'

describe('EmptyState', () => {
  it('uses a level-three heading by default', () => {
    render(<EmptyState title="Default heading" description="Default hierarchy." />)

    expect(screen.getByRole('heading', { level: 3, name: 'Default heading' })).toBeVisible()
  })

  it('supports a semantic level-two heading', () => {
    render(<EmptyState title="Section heading" description="Section hierarchy." headingLevel={2} />)

    expect(screen.getByRole('heading', { level: 2, name: 'Section heading' })).toBeVisible()
  })
})
