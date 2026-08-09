import type { AudioStreamMetadata, ImportedVideo } from '@shared/media'
import { ListVideo } from 'lucide-react'

import { EmptyState } from './empty-state'

interface MediaPropertiesProps {
  readonly video: ImportedVideo | null
}

const decimalFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
  useGrouping: false
})

const UNAVAILABLE = 'Unavailable'
const isPositiveFinite = (value: number): boolean => Number.isFinite(value) && value > 0
const isPositiveInteger = (value: number): boolean => Number.isSafeInteger(value) && value > 0
const isStreamIndex = (value: number): boolean => Number.isSafeInteger(value) && value >= 0

const formatBytes = (bytes: number): string => {
  if (!isPositiveFinite(bytes)) {
    return UNAVAILABLE
  }
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'] as const
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  const unit = units[unitIndex] ?? 'B'
  return `${decimalFormatter.format(value)} ${unit}`
}

const formatDuration = (seconds: number): string => {
  if (!isPositiveFinite(seconds)) {
    return UNAVAILABLE
  }
  const wholeSeconds = Math.round(seconds)
  const hours = Math.floor(wholeSeconds / 3600)
  const minutes = Math.floor((wholeSeconds % 3600) / 60)
  const remainder = wholeSeconds % 60
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes)}:${String(remainder).padStart(2, '0')}`
}

const Property = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">{label}</dt>
    <dd className="mt-1 min-w-0 break-words text-sm text-text">{value}</dd>
  </div>
)

function AudioStream({ stream }: { readonly stream: AudioStreamMetadata }) {
  const streamIndex = isStreamIndex(stream.index) ? String(stream.index) : UNAVAILABLE
  const channels = isPositiveInteger(stream.channels)
    ? `${String(stream.channels)} ${stream.channels === 1 ? 'channel' : 'channels'}${
        stream.channelLayout === undefined ? '' : ` (${stream.channelLayout})`
      }`
    : UNAVAILABLE
  const sampleRate =
    stream.sampleRate !== undefined && isPositiveFinite(stream.sampleRate)
      ? `${decimalFormatter.format(stream.sampleRate / 1000)} kHz`
      : UNAVAILABLE

  return (
    <section
      role="group"
      aria-label={`Audio stream ${streamIndex}`}
      className="min-w-0 rounded-lg border border-border bg-background p-3"
    >
      <h4 className="text-sm font-semibold text-text">Audio stream {streamIndex}</h4>
      <dl className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <Property label="Codec" value={stream.codec} />
        <Property label="Channels" value={channels} />
        {stream.sampleRate !== undefined && <Property label="Sample rate" value={sampleRate} />}
        {stream.language !== undefined && <Property label="Language" value={stream.language} />}
      </dl>
    </section>
  )
}

export function MediaProperties({ video }: MediaPropertiesProps) {
  if (video === null) {
    return (
      <EmptyState
        title="No media properties"
        description="Video metadata will appear after a successful import."
        icon={<ListVideo aria-hidden="true" className="size-6" />}
      />
    )
  }

  const fps = isPositiveFinite(video.fps)
    ? `${decimalFormatter.format(video.fps)} fps`
    : UNAVAILABLE
  const resolution =
    isPositiveInteger(video.width) && isPositiveInteger(video.height)
      ? `${String(video.width)} × ${String(video.height)}`
      : UNAVAILABLE
  const codec = video.profile === undefined ? video.codec : `${video.codec} (${video.profile})`

  return (
    <div className="min-w-0 space-y-5 overflow-auto p-4">
      <div className="min-w-0">
        <h3 className="text-xs font-medium uppercase tracking-wide text-text-muted">Filename</h3>
        <p title={video.filename} className="mt-1 min-w-0 truncate text-sm font-semibold text-text">
          {video.filename}
        </p>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <Property label="File size" value={formatBytes(video.sizeBytes)} />
        <Property label="Duration" value={formatDuration(video.durationSeconds)} />
        <Property label="Resolution" value={resolution} />
        <Property label="Frame rate" value={fps} />
        <Property label="Video codec" value={codec} />
      </dl>
      <section className="min-w-0">
        <h3 className="text-sm font-semibold text-text">Audio</h3>
        {video.audioStreams.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">No audio streams</p>
        ) : (
          <div className="mt-3 min-w-0 space-y-3">
            {video.audioStreams.map((stream, position) => (
              <AudioStream key={`${String(stream.index)}-${String(position)}`} stream={stream} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
