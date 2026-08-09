import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EditorLayout } from './editor-layout'
import {
  EDITOR_LAYOUT_GAP,
  EDITOR_LAYOUT_MIN_WIDTH,
  EDITOR_LAYOUT_PADDING,
  EDITOR_MEDIA_MIN_WIDTH,
  EDITOR_PREVIEW_MIN_WIDTH,
  EDITOR_PROPERTIES_MIN_WIDTH
} from './editor-layout-config'

describe('EditorLayout', () => {
  it('places each editor area in a named layout wrapper', () => {
    render(
      <EditorLayout
        media={<span>Media content</span>}
        preview={<span>Preview content</span>}
        properties={<span>Properties content</span>}
        timeline={<span>Timeline content</span>}
      />
    )

    expect(screen.getByText('Media content').parentElement).toHaveAttribute(
      'data-editor-region',
      'media'
    )
    expect(screen.getByText('Preview content').parentElement).toHaveAttribute(
      'data-editor-region',
      'preview'
    )
    expect(screen.getByText('Properties content').parentElement).toHaveAttribute(
      'data-editor-region',
      'properties'
    )
    expect(screen.getByText('Timeline content').parentElement).toHaveAttribute(
      'data-editor-region',
      'timeline'
    )
  })

  it('spans the timeline across the full grid width', () => {
    render(
      <EditorLayout
        media={<span>Media content</span>}
        preview={<span>Preview content</span>}
        properties={<span>Properties content</span>}
        timeline={<span>Timeline content</span>}
      />
    )

    expect(screen.getByText('Timeline content').parentElement).toHaveClass('col-span-3')
  })

  it('renders its grid template from the exported panel widths', () => {
    render(
      <EditorLayout
        media={<span>Media content</span>}
        preview={<span>Preview content</span>}
        properties={<span>Properties content</span>}
        timeline={<span>Timeline content</span>}
      />
    )

    const layout = screen.getByText('Media content').parentElement?.parentElement
    const expectedTemplate = `minmax(${EDITOR_MEDIA_MIN_WIDTH.toString()}px, 0.8fr) minmax(${EDITOR_PREVIEW_MIN_WIDTH.toString()}px, 2fr) minmax(${EDITOR_PROPERTIES_MIN_WIDTH.toString()}px, 0.9fr)`

    if (!(layout instanceof HTMLElement)) {
      throw new TypeError('Missing editor grid')
    }

    expect(layout.style.gridTemplateColumns).toBe(expectedTemplate)
  })

  it('keeps a native-frame tolerance below the nominal 768px editor width', () => {
    expect(EDITOR_MEDIA_MIN_WIDTH).toBe(168)
    expect(EDITOR_PREVIEW_MIN_WIDTH).toBe(328)
    expect(EDITOR_PROPERTIES_MIN_WIDTH).toBe(192)
    expect(EDITOR_LAYOUT_GAP).toBe(12)
    expect(EDITOR_LAYOUT_PADDING).toBe(12)
    expect(EDITOR_LAYOUT_MIN_WIDTH).toBe(
      EDITOR_MEDIA_MIN_WIDTH +
        EDITOR_PREVIEW_MIN_WIDTH +
        EDITOR_PROPERTIES_MIN_WIDTH +
        EDITOR_LAYOUT_GAP * 2 +
        EDITOR_LAYOUT_PADDING * 2
    )
    expect(EDITOR_LAYOUT_MIN_WIDTH).toBe(736)
    expect(768 - EDITOR_LAYOUT_MIN_WIDTH).toBeGreaterThanOrEqual(32)
  })
})
