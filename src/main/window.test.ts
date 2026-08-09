import { describe, expect, it } from 'vitest'

import { createWindowOptions, isAllowedNavigation } from './window.js'

describe('createWindowOptions', () => {
  it('uses the planned desktop dimensions and hidden startup behavior', () => {
    expect(createWindowOptions('/safe/preload.js')).toMatchObject({
      width: 1440,
      height: 900,
      minWidth: 1024,
      minHeight: 700,
      useContentSize: true,
      show: false
    })
  })

  it('enforces isolated and sandboxed renderer preferences', () => {
    const options = createWindowOptions('/safe/preload.js')

    expect(options.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: '/safe/preload.js'
    })
  })
})

describe('isAllowedNavigation', () => {
  it('accepts same-origin development paths', () => {
    expect(isAllowedNavigation('http://localhost:5173/editor', 'http://localhost:5173/')).toBe(true)
  })

  it('accepts an exact matching file URL', () => {
    const rendererUrl = 'file:///Applications/Offline%20Subtitle%20Editor/index.html'

    expect(isAllowedNavigation(rendererUrl, rendererUrl)).toBe(true)
  })

  it('rejects https origins that differ from the renderer origin', () => {
    expect(isAllowedNavigation('https://example.com/editor', 'http://localhost:5173/')).toBe(false)
  })

  it('rejects cross-protocol navigation even when hosts match', () => {
    expect(isAllowedNavigation('https://localhost:5173/editor', 'http://localhost:5173/')).toBe(
      false
    )
  })

  it('rejects file URLs that do not exactly match the renderer URL', () => {
    expect(
      isAllowedNavigation(
        'file:///Applications/Offline%20Subtitle%20Editor/other.html',
        'file:///Applications/Offline%20Subtitle%20Editor/index.html'
      )
    ).toBe(false)
  })

  it('rejects invalid URLs', () => {
    expect(isAllowedNavigation('not a url', 'http://localhost:5173/')).toBe(false)
    expect(isAllowedNavigation('http://localhost:5173/', 'not a url')).toBe(false)
  })
})
