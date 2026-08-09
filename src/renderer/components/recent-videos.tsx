import type { RecentVideo } from '@shared/media'
import { FolderOpen, Trash2 } from 'lucide-react'

interface RecentVideosProps {
  readonly recents: readonly RecentVideo[]
  readonly selectedRecentId: string | null
  readonly onOpen: (id: string) => Promise<void> | void
  readonly onRemove: (id: string) => Promise<void> | void
}

export function RecentVideos({ onOpen, onRemove, recents, selectedRecentId }: RecentVideosProps) {
  if (recents.length === 0) {
    return <p className="p-4 text-sm text-text-muted">No recent videos</p>
  }

  return (
    <ul className="min-w-0 space-y-2 p-3" aria-label="Recent videos">
      {recents.map((recent) => (
        <li
          key={recent.id}
          aria-label={recent.filename}
          aria-current={recent.id === selectedRecentId ? 'true' : undefined}
          className={`min-w-0 rounded-lg border p-3 ${
            recent.id === selectedRecentId
              ? 'border-accent bg-surface-raised'
              : 'border-border bg-background'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <p
              title={recent.filename}
              className="min-w-0 flex-1 truncate text-sm font-medium text-text"
            >
              {recent.filename}
            </p>
            {!recent.available && (
              <span className="shrink-0 rounded bg-surface-raised px-2 py-1 text-xs text-text-muted">
                Unavailable
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-text-muted">
            {recent.width} × {recent.height}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {recent.available && (
              <button
                type="button"
                aria-label={`Open ${recent.filename}`}
                className="inline-flex min-h-9 items-center gap-2 rounded-md bg-accent px-3 text-xs font-semibold text-background"
                onClick={() => void onOpen(recent.id)}
              >
                <FolderOpen aria-hidden="true" className="size-4" />
                Open
              </button>
            )}
            <button
              type="button"
              aria-label={`Remove ${recent.filename}`}
              className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-xs font-semibold text-text"
              onClick={() => void onRemove(recent.id)}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Remove
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
