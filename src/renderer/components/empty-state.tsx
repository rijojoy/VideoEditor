import type { ReactNode } from 'react'

interface EmptyStateProps {
  readonly title: string
  readonly description: string
  readonly icon?: ReactNode
  readonly action?: ReactNode
  readonly headingLevel?: 1 | 2 | 3 | 4 | 5 | 6
}

const headingTags = {
  1: 'h1',
  2: 'h2',
  3: 'h3',
  4: 'h4',
  5: 'h5',
  6: 'h6'
} as const

export function EmptyState({
  action,
  description,
  headingLevel = 3,
  icon,
  title
}: EmptyStateProps) {
  const Heading = headingTags[headingLevel]

  return (
    <div className="grid h-full min-h-48 place-items-center p-6 text-center">
      <div className="max-w-sm">
        {icon !== undefined && (
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-surface-raised text-accent">
            {icon}
          </div>
        )}
        <Heading className="font-semibold text-text">{title}</Heading>
        <p className="mt-2 text-sm leading-6 text-text-muted">{description}</p>
        {action !== undefined && <div className="mt-5">{action}</div>}
      </div>
    </div>
  )
}
