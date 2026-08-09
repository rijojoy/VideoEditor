import type { ReactNode } from 'react'

import { EDITOR_LAYOUT_STYLE } from './editor-layout-config'

interface EditorLayoutProps {
  readonly media: ReactNode
  readonly preview: ReactNode
  readonly properties: ReactNode
  readonly timeline: ReactNode
}

export function EditorLayout({ media, preview, properties, timeline }: EditorLayoutProps) {
  return (
    <div
      className="grid h-full min-h-[620px] grid-rows-[minmax(320px,2fr)_minmax(220px,1fr)] gap-3 p-3"
      style={EDITOR_LAYOUT_STYLE}
    >
      <div data-editor-region="media" className="min-h-0 min-w-0">
        {media}
      </div>
      <div data-editor-region="preview" className="min-h-0 min-w-0">
        {preview}
      </div>
      <div data-editor-region="properties" className="min-h-0 min-w-0">
        {properties}
      </div>
      <div data-editor-region="timeline" className="col-span-3 min-h-0 min-w-0">
        {timeline}
      </div>
    </div>
  )
}
