import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { App } from './app'
import { useUiStore } from './store/ui-store'

function LocationProbe() {
  const location = useLocation()

  return <output data-testid="current-location">{location.pathname}</output>
}

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <LocationProbe />
    </MemoryRouter>
  )
}

describe('App routes', () => {
  it.each([
    ['/', 'Home'],
    ['/projects', 'Projects'],
    ['/settings', 'Settings']
  ])('renders %s with the %s page heading', (path, heading) => {
    renderRoute(path)

    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  })

  it('links Home to the editor', () => {
    renderRoute('/')

    fireEvent.click(screen.getByRole('link', { name: 'Explore editor' }))

    expect(screen.getByTestId('current-location')).toHaveTextContent('/editor')
    expect(screen.getByRole('heading', { level: 1, name: 'Editor' })).toBeVisible()
  })

  it('links Home to Projects', () => {
    renderRoute('/')

    fireEvent.click(screen.getByRole('link', { name: 'View projects' }))

    expect(screen.getByTestId('current-location')).toHaveTextContent('/projects')
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible()
  })

  it('states the stable offline guarantee on Home', () => {
    renderRoute('/')

    expect(
      screen.getByText('Phase 1 requires no network connection or cloud account.')
    ).toBeVisible()
  })

  it('explains local project storage and opens the editor from Projects', () => {
    renderRoute('/projects')

    expect(
      screen.getByRole('heading', { level: 2, name: 'Projects begin in a later phase' })
    ).toBeVisible()
    expect(
      screen.getByText(/project data and selected media will remain on this device/i)
    ).toBeVisible()

    fireEvent.click(screen.getByRole('link', { name: 'Open editor' }))

    expect(screen.getByTestId('current-location')).toHaveTextContent('/editor')
  })

  it.each([
    ['Processing mode', 'Local only'],
    ['Project storage', 'On this device'],
    ['Network requirement', 'None']
  ])('associates the %s setting with %s', (label, value) => {
    renderRoute('/settings')

    const labelText = screen.getByText(label)
    const term = labelText.closest('dt')
    const definition = term?.nextElementSibling

    if (!(definition instanceof HTMLElement)) {
      throw new TypeError(`Missing paired definition for ${label}`)
    }

    expect(term).toContainElement(labelText)
    expect(definition.tagName).toBe('DD')
    expect(within(definition).getByText(value)).toBeVisible()
  })

  it('renders the four accessible editor regions', () => {
    renderRoute('/editor')

    expect(screen.getByRole('region', { name: 'Media' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Video preview' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Timeline' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'Properties' })).toBeVisible()
  })

  it('updates the active editor panel through panel interaction', () => {
    renderRoute('/editor')

    const timeline = screen.getByRole('region', { name: 'Timeline' })
    fireEvent.click(timeline)

    expect(useUiStore.getState().activeEditorPanel).toBe('timeline')
    expect(timeline).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('region', { name: 'Video preview' })).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('routes unknown paths to Home', () => {
    renderRoute('/not-a-route')

    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    expect(screen.getByTestId('current-location').textContent).toBe('/')
  })
})
