import type { ReactNode } from 'react'

interface PageHeaderProps {
  readonly title: string
  readonly description?: string
  readonly action?: ReactNode
}

export function PageHeader({ action, description, title }: PageHeaderProps) {
  return (
    <header className="flex items-start justify-between gap-6 border-b border-border px-8 py-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
        {description !== undefined && (
          <p className="mt-2 max-w-3xl text-sm leading-6 text-text-muted">{description}</p>
        )}
      </div>
      {action !== undefined && <div className="shrink-0">{action}</div>}
    </header>
  )
}
