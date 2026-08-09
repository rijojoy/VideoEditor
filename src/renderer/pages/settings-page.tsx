import { CloudOff, HardDrive, Laptop } from 'lucide-react'

import { PageHeader } from '../components/page-header'

const settings = [
  {
    label: 'Processing mode',
    value: 'Local only',
    description: 'Future media processing is designed to run on this computer.',
    icon: Laptop
  },
  {
    label: 'Project storage',
    value: 'On this device',
    description: 'Future project data will not be stored in a cloud workspace.',
    icon: HardDrive
  },
  {
    label: 'Network requirement',
    value: 'None',
    description: 'The Phase 1 desktop shell does not require a network connection.',
    icon: CloudOff
  }
] as const

export function SettingsPage() {
  return (
    <div className="min-h-full bg-background">
      <PageHeader
        title="Settings"
        description="Current application guarantees. These values are read-only in Phase 1."
        action={
          <span className="rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent-strong">
            Phase 1 defaults
          </span>
        }
      />

      <div className="mx-auto max-w-4xl p-8">
        <section
          aria-labelledby="privacy-settings-heading"
          className="overflow-hidden rounded-2xl border border-border bg-surface"
        >
          <div className="border-b border-border px-6 py-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">
              Application
            </p>
            <h2 id="privacy-settings-heading" className="mt-2 text-lg font-semibold text-text">
              Privacy and storage
            </h2>
          </div>

          <dl className="divide-y divide-border">
            {settings.map(({ description, icon: Icon, label, value }) => (
              <div
                key={label}
                className="grid grid-cols-[minmax(180px,0.8fr)_minmax(0,1.4fr)] items-center gap-6 px-6 py-5"
              >
                <dt className="flex min-w-0 items-start gap-4">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-accent">
                    <Icon aria-hidden="true" className="size-5" />
                  </div>
                  <span className="pt-2 font-medium text-text">{label}</span>
                </dt>
                <dd className="grid grid-cols-[minmax(180px,1fr)_auto] items-center gap-6">
                  <span className="text-sm leading-6 text-text-muted">{description}</span>
                  <span className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-text">
                    {value}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <p className="mt-4 text-sm leading-6 text-text-muted">
          Media workflows are not available yet. Additional controls will appear only when their
          underlying local features are implemented.
        </p>
      </div>
    </div>
  )
}
