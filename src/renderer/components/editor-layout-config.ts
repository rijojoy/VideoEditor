import type { CSSProperties } from 'react'

export const EDITOR_MEDIA_MIN_WIDTH = 168
export const EDITOR_PREVIEW_MIN_WIDTH = 328
export const EDITOR_PROPERTIES_MIN_WIDTH = 192
export const EDITOR_LAYOUT_GAP = 12
export const EDITOR_LAYOUT_PADDING = 12
export const EDITOR_LAYOUT_MIN_WIDTH =
  EDITOR_MEDIA_MIN_WIDTH +
  EDITOR_PREVIEW_MIN_WIDTH +
  EDITOR_PROPERTIES_MIN_WIDTH +
  EDITOR_LAYOUT_GAP * 2 +
  EDITOR_LAYOUT_PADDING * 2

export const EDITOR_LAYOUT_STYLE: CSSProperties = {
  gridTemplateColumns: `minmax(${EDITOR_MEDIA_MIN_WIDTH.toString()}px, 0.8fr) minmax(${EDITOR_PREVIEW_MIN_WIDTH.toString()}px, 2fr) minmax(${EDITOR_PROPERTIES_MIN_WIDTH.toString()}px, 0.9fr)`
}
