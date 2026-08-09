import type { ImportedVideo } from '@shared/media'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MediaProperties } from './media-properties'

const video: ImportedVideo = {
  sessionId: '00000000-0000-4000-8000-000000000001',
  recentId: '00000000-0000-4000-8000-000000000011',
  previewUrl: 'media://video/00000000-0000-4000-8000-000000000001',
  filename: 'feature-film-with-an-intentionally-long-name.mp4',
  sizeBytes: 1_572_864,
  durationSeconds: 3723.4,
  width: 3840,
  height: 2160,
  fps: 30000 / 1001,
  codec: 'h264',
  profile: 'High',
  audioStreams: [
    {
      index: 1,
      codec: 'aac',
      channels: 2,
      channelLayout: 'stereo',
      sampleRate: 48_000,
      language: 'eng'
    },
    {
      index: 3,
      codec: 'ac3',
      channels: 6
    }
  ]
}

const expectPropertyUnavailable = (label: string) => {
  const container = screen.getByText(label).parentElement
  expect(container).not.toBeNull()
  expect(container).toHaveTextContent('Unavailable')
}

describe('MediaProperties', () => {
  it('renders a stable, human-readable video summary', () => {
    render(<MediaProperties video={video} />)

    expect(screen.getByTitle(video.filename)).toHaveTextContent(video.filename)
    expect(screen.getByText('1.5 MiB')).toBeVisible()
    expect(screen.getByText('1:02:03')).toBeVisible()
    expect(screen.getByText('3840 × 2160')).toBeVisible()
    expect(screen.getByText('29.97 fps')).toBeVisible()
    expect(screen.getByText('h264 (High)')).toBeVisible()
  })

  it('renders every audio stream and its optional metadata', () => {
    render(<MediaProperties video={video} />)

    const first = screen.getByRole('group', { name: 'Audio stream 1' })
    expect(within(first).getByText('aac')).toBeVisible()
    expect(within(first).getByText('2 channels (stereo)')).toBeVisible()
    expect(within(first).getByText('48 kHz')).toBeVisible()
    expect(within(first).getByText('eng')).toBeVisible()

    const second = screen.getByRole('group', { name: 'Audio stream 3' })
    expect(within(second).getByText('ac3')).toBeVisible()
    expect(within(second).getByText('6 channels')).toBeVisible()
    expect(screen.getAllByRole('group', { name: /Audio stream/u })).toHaveLength(2)
  })

  it('renders a clear no-audio state', () => {
    render(<MediaProperties video={{ ...video, audioStreams: [] }} />)

    expect(screen.getByText('No audio streams')).toBeVisible()
  })

  it('renders an empty state without selected media', () => {
    render(<MediaProperties video={null} />)

    expect(screen.getByText('No media properties')).toBeVisible()
  })

  it('guards formatting against non-finite frame rates', () => {
    render(<MediaProperties video={{ ...video, fps: Number.POSITIVE_INFINITY }} />)

    expectPropertyUnavailable('Frame rate')
  })

  it.each([
    ['File size', { sizeBytes: Number.NaN }],
    ['Duration', { durationSeconds: -1 }],
    ['Resolution', { width: Number.POSITIVE_INFINITY }],
    ['Resolution', { height: 0 }],
    ['Frame rate', { fps: 0 }]
  ] as const)('renders invalid %s independently as unavailable', (label, override) => {
    render(<MediaProperties video={{ ...video, ...override }} />)

    expectPropertyUnavailable(label)
    expect(screen.getByText('h264 (High)')).toBeVisible()
  })

  it('uses deterministic rounding for duration, bytes, FPS, and sample rate', () => {
    render(
      <MediaProperties
        video={{
          ...video,
          sizeBytes: 1535,
          durationSeconds: 59.6,
          fps: 23.999,
          audioStreams: [{ index: 1, codec: 'aac', channels: 1, sampleRate: 44_150 }]
        }}
      />
    )

    expect(screen.getByText('1.5 KiB')).toBeVisible()
    expect(screen.getByText('1:00')).toBeVisible()
    expect(screen.getByText('24 fps')).toBeVisible()
    expect(screen.getByText('44.15 kHz')).toBeVisible()
  })

  it('renders each invalid audio numeric field safely without hiding valid metadata', () => {
    render(
      <MediaProperties
        video={{
          ...video,
          audioStreams: [
            {
              index: -1,
              codec: 'aac',
              channels: 0,
              sampleRate: Number.NaN,
              language: 'eng'
            }
          ]
        }}
      />
    )

    const stream = screen.getByRole('group', { name: 'Audio stream Unavailable' })
    expect(within(stream).getByText('aac')).toBeVisible()
    expect(within(stream).getByText('eng')).toBeVisible()
    expect(within(stream).getAllByText('Unavailable')).toHaveLength(2)
  })
})
