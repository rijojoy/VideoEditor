import { describe, expect, it } from 'vitest'

import { useUiStore } from './ui-store'

describe('useUiStore', () => {
  it('toggles the sidebar from its expanded default', () => {
    expect(useUiStore.getState().isSidebarCollapsed).toBe(false)

    useUiStore.getState().toggleSidebar()

    expect(useUiStore.getState().isSidebarCollapsed).toBe(true)
  })

  it('sets the active editor panel', () => {
    expect(useUiStore.getState().activeEditorPanel).toBe('preview')

    useUiStore.getState().setActiveEditorPanel('timeline')

    expect(useUiStore.getState().activeEditorPanel).toBe('timeline')
  })
})
