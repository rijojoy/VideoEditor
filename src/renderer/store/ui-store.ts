import { create } from 'zustand'

export type EditorPanel = 'media' | 'preview' | 'timeline' | 'properties'

export interface UiState {
  readonly isSidebarCollapsed: boolean
  readonly activeEditorPanel: EditorPanel
  readonly toggleSidebar: () => void
  readonly setActiveEditorPanel: (panel: EditorPanel) => void
}

export const useUiStore = create<UiState>((set) => ({
  isSidebarCollapsed: false,
  activeEditorPanel: 'preview',
  toggleSidebar: () => {
    set((state) => ({
      isSidebarCollapsed: !state.isSidebarCollapsed
    }))
  },
  setActiveEditorPanel: (activeEditorPanel) => {
    set({ activeEditorPanel })
  }
}))
