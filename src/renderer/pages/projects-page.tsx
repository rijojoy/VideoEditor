import { ArrowRight, FolderOpen } from 'lucide-react'
import { Link } from 'react-router-dom'

import { EmptyState } from '../components/empty-state'
import { PageHeader } from '../components/page-header'

export function ProjectsPage() {
  return (
    <div className="flex min-h-full flex-col bg-background">
      <PageHeader
        title="Projects"
        description="Project organization and media import will be introduced in a later phase."
        action={
          <span className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-muted">
            0 projects
          </span>
        }
      />

      <div className="flex flex-1 p-8">
        <section
          aria-label="Project library"
          className="flex min-h-[460px] flex-1 overflow-hidden rounded-2xl border border-border bg-surface"
        >
          <EmptyState
            title="Projects begin in a later phase"
            description="When project creation and import arrive, project data and selected media will remain on this device. For now, you can explore the editor layout."
            headingLevel={2}
            icon={<FolderOpen aria-hidden="true" className="size-6" />}
            action={
              <Link
                to="/editor"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-background transition-colors hover:bg-accent-strong"
              >
                Open editor
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            }
          />
        </section>
      </div>
    </div>
  )
}
