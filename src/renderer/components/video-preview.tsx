import type { ImportedVideo } from '@shared/media'
import { Film } from 'lucide-react'
import { useState } from 'react'

import { EmptyState } from './empty-state'

interface VideoPreviewProps {
  readonly video: ImportedVideo | null
}

function VideoPreviewSource({ video }: { readonly video: ImportedVideo }) {
  const [hasDecodeError, setHasDecodeError] = useState(false)
  const [isReady, setIsReady] = useState(false)

  return (
    <figure className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-auto p-4">
      <video
        aria-label="Video preview"
        className="min-h-0 w-full flex-1 rounded-lg bg-black object-contain"
        src={video.previewUrl}
        controls
        preload="metadata"
        onLoadedMetadata={() => {
          setHasDecodeError(false)
          setIsReady(true)
        }}
        onError={() => {
          setIsReady(false)
          setHasDecodeError(true)
        }}
      />
      <figcaption title={video.filename} className="min-w-0 truncate text-sm text-text-muted">
        {video.filename}
      </figcaption>
      {isReady && (
        <p role="status" className="text-sm text-text-muted">
          Preview ready
        </p>
      )}
      {hasDecodeError && (
        <p role="alert" className="text-sm text-amber-300">
          This video was imported, but its codec cannot be previewed here.
        </p>
      )}
    </figure>
  )
}

export function VideoPreview({ video }: VideoPreviewProps) {
  if (video === null) {
    return (
      <EmptyState
        title="No video selected"
        description="Import or open a recent video to preview it."
        icon={<Film aria-hidden="true" className="size-6" />}
      />
    )
  }

  return <VideoPreviewSource key={video.previewUrl} video={video} />
}
