import type { ReactNode } from 'react'

interface PanelProps {
  readonly title: string
  readonly action?: ReactNode
  readonly isActive: boolean
  readonly onActivate: () => void
  readonly children: ReactNode
  readonly className?: string
}

export function Panel({
  action,
  children,
  className = '',
  isActive,
  onActivate,
  title
}: PanelProps) {
  return (
    <section
      aria-label={title}
      aria-current={isActive ? 'true' : undefined}
      tabIndex={0}
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-surface ${
        isActive ? 'border-accent shadow-[0_0_0_1px_var(--accent)]' : 'border-border'
      } ${className}`}
      onClick={onActivate}
      onFocus={onActivate}
    >
      <header className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-4">
        <h2 className="truncate text-sm font-semibold text-text">{title}</h2>
        {(isActive || action !== undefined) && (
          <div className="flex shrink-0 items-center gap-2">
            {isActive && (
              <span className="rounded border border-accent px-1.5 py-0.5 text-xs font-semibold text-accent-strong">
                Active
              </span>
            )}
            {action}
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  )
}
