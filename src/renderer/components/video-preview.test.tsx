import type { ImportedVideo } from '@shared/media'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { VideoPreview } from './video-preview'

const video: ImportedVideo = {
  sessionId: '00000000-0000-4000-8000-000000000001',
  recentId: '00000000-0000-4000-8000-000000000011',
  previewUrl: 'media://video/00000000-0000-4000-8000-000000000001',
  filename: 'preview.mp4',
  sizeBytes: 2048,
  durationSeconds: 12,
  width: 1920,
  height: 1080,
  fps: 24,
  codec: 'h264',
  audioStreams: []
}

const nextVideo: ImportedVideo = {
  ...video,
  sessionId: '00000000-0000-4000-8000-000000000002',
  previewUrl: 'media://video/00000000-0000-4000-8000-000000000002',
  filename: 'next.webm'
}

describe('VideoPreview', () => {
  it('renders an empty state without selected media', () => {
    render(<VideoPreview video={null} />)

    expect(screen.getByText('No video selected')).toBeVisible()
    expect(screen.queryByLabelText('Video preview')).not.toBeInTheDocument()
  })

  it('uses native metadata-only controls for the opaque media URL', () => {
    render(<VideoPreview video={video} />)

    const preview = screen.getByLabelText('Video preview')
    expect(preview).toHaveAttribute('src', video.previewUrl)
    expect(preview).toHaveAttribute('controls')
    expect(preview).toHaveAttribute('preload', 'metadata')
  })

  it('announces when metadata is ready', () => {
    render(<VideoPreview video={video} />)

    fireEvent.loadedMetadata(screen.getByLabelText('Video preview'))

    expect(screen.getByRole('status')).toHaveTextContent('Preview ready')
  })

  it('shows a codec error without discarding the selected preview metadata', () => {
    render(<VideoPreview video={video} />)

    fireEvent.error(screen.getByLabelText('Video preview'))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This video was imported, but its codec cannot be previewed here.'
    )
    expect(screen.getByText(video.filename)).toBeVisible()
  })

  it('clears a prior decode error when a different video is selected', () => {
    const { rerender } = render(<VideoPreview video={video} />)
    fireEvent.error(screen.getByLabelText('Video preview'))

    rerender(
      <VideoPreview
        video={{
          ...video,
          sessionId: '00000000-0000-4000-8000-000000000002',
          previewUrl: 'media://video/00000000-0000-4000-8000-000000000002',
          filename: 'next.webm'
        }}
      />
    )

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('remounts and isolates lifecycle state across A-B-A source changes', () => {
    const { rerender } = render(<VideoPreview video={video} />)
    const firstA = screen.getByLabelText('Video preview')
    fireEvent.loadedMetadata(firstA)

    rerender(<VideoPreview video={nextVideo} />)
    const sourceB = screen.getByLabelText('Video preview')
    expect(sourceB).not.toBe(firstA)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    fireEvent.error(firstA)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.error(sourceB)
    expect(screen.getByRole('alert')).toBeVisible()

    rerender(<VideoPreview video={video} />)
    const secondA = screen.getByLabelText('Video preview')
    expect(secondA).not.toBe(firstA)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.loadedMetadata(sourceB)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('remounts clean lifecycle state across A-null-A changes', () => {
    const { rerender } = render(<VideoPreview video={video} />)
    const firstA = screen.getByLabelText('Video preview')
    fireEvent.error(firstA)

    rerender(<VideoPreview video={null} />)
    expect(screen.getByText('No video selected')).toBeVisible()

    rerender(<VideoPreview video={video} />)
    const secondA = screen.getByLabelText('Video preview')
    expect(secondA).not.toBe(firstA)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    fireEvent.error(firstA)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
