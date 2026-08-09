import { describe, expect, it } from 'vitest'

import { normalizeProbeOutput, parseFrameRate } from './normalize-metadata.js'

const validProbeOutput = {
  format: {
    duration: '1.024000',
    size: '2929'
  },
  streams: [
    {
      index: 0,
      codec_type: 'video',
      codec_name: 'h264',
      profile: 'High',
      width: 16,
      height: 16,
      avg_frame_rate: '30000/1001',
      r_frame_rate: '30/1'
    },
    {
      index: 2,
      codec_type: 'audio',
      codec_name: 'aac',
      channels: 1,
      channel_layout: 'mono',
      sample_rate: '8000',
      tags: { language: 'eng' }
    },
    {
      index: 1,
      codec_type: 'audio',
      codec_name: 'opus',
      channels: 2
    }
  ]
}

describe('parseFrameRate', () => {
  it('parses a rational frame rate', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97003, 5)
  })

  it('parses integer and numeric frame rates', () => {
    expect(parseFrameRate('25')).toBe(25)
    expect(parseFrameRate(50)).toBe(50)
  })

  it.each([undefined, null, '', '1/0', '0/1', '-1', 'NaN', Number.POSITIVE_INFINITY])(
    'rejects a non-positive or non-finite frame rate: %s',
    (value) => {
      expect(parseFrameRate(value)).toBeNull()
    }
  )
})

describe('normalizeProbeOutput', () => {
  it('normalizes valid video and sorted audio streams', () => {
    const metadata = normalizeProbeOutput(validProbeOutput, { filename: 'tiny-video.mp4' })

    expect(metadata).toEqual({
      filename: 'tiny-video.mp4',
      sizeBytes: 2929,
      durationSeconds: 1.024,
      width: 16,
      height: 16,
      fps: metadata.fps,
      codec: 'h264',
      profile: 'High',
      audioStreams: [
        { index: 1, codec: 'opus', channels: 2 },
        {
          index: 2,
          codec: 'aac',
          channels: 1,
          channelLayout: 'mono',
          sampleRate: 8000,
          language: 'eng'
        }
      ]
    })
    expect(metadata.fps).toBeCloseTo(29.97003, 5)
  })

  it('falls back to r_frame_rate when avg_frame_rate is invalid', () => {
    const output = structuredClone(validProbeOutput)
    const videoStream = output.streams[0]
    if (videoStream === undefined) {
      throw new Error('test fixture requires a video stream')
    }
    videoStream.avg_frame_rate = '0/0'

    expect(normalizeProbeOutput(output, { filename: 'video.mp4' }).fps).toBe(30)
  })

  it.each([
    ['missing duration', { format: { size: '1' }, streams: validProbeOutput.streams }],
    [
      'invalid dimensions',
      {
        ...validProbeOutput,
        streams: [{ ...validProbeOutput.streams[0], width: 0 }]
      }
    ],
    ['no video stream', { ...validProbeOutput, streams: validProbeOutput.streams.slice(1) }],
    ['non-object root', 'not-json-object']
  ])('rejects malformed metadata with %s', (_name, output) => {
    expect(() => normalizeProbeOutput(output, { filename: 'video.mp4' })).toThrow(
      'malformed ffprobe metadata'
    )
  })

  it('skips invalid audio streams and omits invalid optional fields', () => {
    const output = {
      ...validProbeOutput,
      streams: [
        { ...validProbeOutput.streams[0], profile: '' },
        { index: 3, codec_type: 'audio', codec_name: 'aac', channels: 0 },
        {
          index: 4,
          codec_type: 'audio',
          codec_name: 'aac',
          channels: 1,
          channel_layout: '',
          sample_rate: 'Infinity',
          tags: { language: 4 }
        }
      ]
    }

    const metadata = normalizeProbeOutput(output, { filename: 'video.mp4' })

    expect(metadata).toEqual({
      filename: 'video.mp4',
      sizeBytes: 2929,
      durationSeconds: 1.024,
      width: 16,
      height: 16,
      fps: metadata.fps,
      codec: 'h264',
      audioStreams: [{ index: 4, codec: 'aac', channels: 1 }]
    })
    expect(metadata).not.toHaveProperty('profile')
    expect(metadata.audioStreams[0]).not.toHaveProperty('channelLayout')
    expect(metadata.audioStreams[0]).not.toHaveProperty('sampleRate')
    expect(metadata.audioStreams[0]).not.toHaveProperty('language')
  })

  it.each([
    ['file size', { ...validProbeOutput, format: { duration: '1', size: '9007199254740992' } }],
    [
      'video width',
      {
        ...validProbeOutput,
        streams: [{ ...validProbeOutput.streams[0], width: 9_007_199_254_740_992 }]
      }
    ]
  ])('rejects unsafe integer %s values', (_name, output) => {
    expect(() => normalizeProbeOutput(output, { filename: 'video.mp4' })).toThrow(
      'malformed ffprobe metadata'
    )
  })

  it('skips audio streams with unsafe integer fields', () => {
    const output = {
      ...validProbeOutput,
      streams: [
        validProbeOutput.streams[0],
        {
          index: 9_007_199_254_740_992,
          codec_type: 'audio',
          codec_name: 'aac',
          channels: 1
        },
        {
          index: 3,
          codec_type: 'audio',
          codec_name: 'aac',
          channels: 9_007_199_254_740_992
        }
      ]
    }

    expect(normalizeProbeOutput(output, { filename: 'video.mp4' }).audioStreams).toEqual([])
  })
})
