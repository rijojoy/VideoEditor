import { ArrowRight, FolderOpen, MonitorPlay, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PageHeader } from '../components/page-header'

const workflowSteps = [
  {
    title: 'Organize locally',
    description: 'Future projects and media will stay on this device by default.',
    icon: FolderOpen
  },
  {
    title: 'Edit in one workspace',
    description: 'The editor shell keeps media, preview, timeline, and properties in view.',
    icon: MonitorPlay
  },
  {
    title: 'Keep control',
    description: 'Phase 1 requires no network connection or cloud account.',
    icon: ShieldCheck
  }
] as const

export function HomePage() {
  return (
    <div className="min-h-full bg-background">
      <PageHeader
        title="Home"
        description="A private desktop foundation for offline video and subtitle editing."
      />

      <div className="mx-auto max-w-6xl p-8">
        <section className="relative overflow-hidden rounded-3xl border border-border bg-surface px-10 py-12">
          <div
            aria-hidden="true"
            className="absolute -right-24 -top-32 size-80 rounded-full bg-accent/10 blur-3xl"
          />
          <div className="relative max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-accent-strong">
              Offline by design
            </p>
            <h2 className="mt-4 text-4xl font-semibold tracking-tight text-text">
              Your editing workspace, kept close.
            </h2>
            <p className="mt-4 max-w-2xl text-base leading-7 text-text-muted">
              Phase 1 establishes the secure desktop shell and editor layout. Media import,
              processing, subtitles, and export arrive in later phases.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/editor"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-background transition-colors hover:bg-accent-strong"
              >
                Explore editor
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link
                to="/projects"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-raised px-5 text-sm font-semibold text-text transition-colors hover:border-accent hover:text-accent-strong"
              >
                View projects
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="workflow-heading" className="mt-8">
          <div className="mb-4 flex items-end justify-between gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">
                Workflow foundation
              </p>
              <h2 id="workflow-heading" className="mt-2 text-xl font-semibold text-text">
                Built for focused, local work
              </h2>
            </div>
            <span className="rounded-full border border-border px-3 py-1 text-xs text-text-muted">
              Phase 1
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            {workflowSteps.map(({ description, icon: Icon, title }, index) => (
              <article
                key={title}
                className="rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-accent/60"
              >
                <div className="flex items-center justify-between">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-surface-raised text-accent">
                    <Icon aria-hidden="true" className="size-5" />
                  </div>
                  <span className="font-mono text-xs text-text-muted">0{index + 1}</span>
                </div>
                <h3 className="mt-5 font-semibold text-text">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-text-muted">{description}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
