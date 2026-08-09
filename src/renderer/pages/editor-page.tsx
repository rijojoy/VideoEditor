import { Captions, Film, MousePointer2, Play, SlidersHorizontal } from 'lucide-react'

import { EditorLayout } from '../components/editor-layout'
import { EmptyState } from '../components/empty-state'
import { Panel } from '../components/panel'
import { useUiStore } from '../store/ui-store'
import type { EditorPanel } from '../store/ui-store'

const rulerMarks = ['0:00', '0:05', '0:10', '0:15', '0:20', '0:25']

export function EditorPage() {
  const activeEditorPanel = useUiStore((state) => state.activeEditorPanel)
  const setActiveEditorPanel = useUiStore((state) => state.setActiveEditorPanel)

  const panelProps = (panel: EditorPanel) => ({
    className: 'h-full',
    isActive: activeEditorPanel === panel,
    onActivate: () => {
      setActiveEditorPanel(panel)
    }
  })

  return (
    <div className="flex h-full min-h-[700px] flex-col bg-background">
      <header className="flex min-h-16 items-center justify-between gap-6 border-b border-border bg-surface px-5">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Film aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="text-sm font-semibold text-text">Editor</h1>
            <p className="mt-0.5 text-xs text-text-muted">Untitled workspace · Phase 1</p>
          </div>
        </div>
        <span className="rounded-full border border-border bg-background px-3 py-1.5 text-xs text-text-muted">
          No media loaded
        </span>
      </header>

      <div className="min-h-0 flex-1">
        <EditorLayout
          media={
            <Panel title="Media" {...panelProps('media')}>
              <EmptyState
                title="No clips yet"
                description="Imported clips will appear here when media import is implemented."
                icon={<Film aria-hidden="true" className="size-6" />}
              />
            </Panel>
          }
          preview={
            <Panel title="Video preview" {...panelProps('preview')}>
              <div className="flex h-full min-h-64 items-center justify-center p-6">
                <div className="aspect-video w-full max-w-4xl overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
                  <div className="grid h-full place-items-center bg-[radial-gradient(circle_at_center,var(--surface-raised),var(--background)_70%)]">
                    <div className="text-center">
                      <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-border bg-surface text-text-muted">
                        <Play aria-hidden="true" className="ml-0.5 size-5" />
                      </div>
                      <p className="mt-4 text-sm font-medium text-text">No media selected</p>
                      <p className="mt-1 text-xs text-text-muted">
                        Preview controls will appear with a selected clip.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </Panel>
          }
          timeline={
            <Panel title="Timeline" {...panelProps('timeline')}>
              <div className="flex h-full min-h-44 flex-col">
                <div
                  aria-hidden="true"
                  className="grid grid-cols-6 border-b border-border bg-background/60 px-5 py-2"
                >
                  {rulerMarks.map((mark) => (
                    <span
                      key={mark}
                      className="border-l border-border pl-2 font-mono text-[10px] text-text-muted"
                    >
                      {mark}
                    </span>
                  ))}
                </div>
                <div className="grid flex-1 place-items-center p-5">
                  <div className="flex items-center gap-3 text-center">
                    <Captions aria-hidden="true" className="size-5 text-accent" />
                    <div className="text-left">
                      <p className="text-sm font-medium text-text">
                        Import a video to begin editing
                      </p>
                      <p className="mt-1 text-xs text-text-muted">
                        Timeline editing is not available in Phase 1.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </Panel>
          }
          properties={
            <Panel title="Properties" {...panelProps('properties')}>
              <EmptyState
                title="Nothing selected"
                description="Select a clip or subtitle here after those editing features are implemented."
                icon={<SlidersHorizontal aria-hidden="true" className="size-6" />}
                action={
                  <span className="inline-flex items-center gap-2 text-xs text-text-muted">
                    <MousePointer2 aria-hidden="true" className="size-4" />
                    Selection details
                  </span>
                }
              />
            </Panel>
          }
        />
      </div>
    </div>
  )
}
