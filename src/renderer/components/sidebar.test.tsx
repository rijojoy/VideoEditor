import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { useUiStore } from '../store/ui-store'
import { Sidebar } from './sidebar'

describe('Sidebar', () => {
  it('provides the primary application navigation', () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/projects')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('link', { name: 'Editor' })).toHaveAttribute('href', '/editor')
  })

  it('identifies the current route accessibly', () => {
    render(
      <MemoryRouter initialEntries={['/projects']}>
        <Sidebar />
      </MemoryRouter>
    )

    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current')
  })

  it('collapses navigation and exposes an expand control', () => {
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }))

    expect(useUiStore.getState().isSidebarCollapsed).toBe(true)
    expect(screen.getByRole('button', { name: 'Expand navigation' })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('title', 'Projects')
  })
})
