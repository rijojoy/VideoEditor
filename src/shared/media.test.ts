import { describe, expect, it } from 'vitest'

import { parseImportedVideoResult, parseRecentVideosResult, parseVoidMediaResult } from './media.js'

const imported = {
  sessionId: '20000000-0000-4000-8000-000000000002',
  recentId: '10000000-0000-4000-8000-000000000001',
  previewUrl: 'media://video/20000000-0000-4000-8000-000000000002',
  filename: 'clip.mp4',
  sizeBytes: 42,
  durationSeconds: 1,
  width: 16,
  height: 16,
  fps: 24,
  codec: 'h264',
  audioStreams: [
    {
      index: 1,
      codec: 'aac',
      channels: 1,
      channelLayout: 'mono',
      sampleRate: 8_000,
      language: 'eng'
    }
  ]
}

describe('media IPC result parsers', () => {
  it('reconstructs an imported DTO without retaining the source object', () => {
    const source = { ok: true, value: imported }
    const parsed = parseImportedVideoResult(source)

    expect(parsed).toEqual(source)
    expect(parsed).not.toBe(source)
    if (parsed?.ok) {
      expect(parsed.value).not.toBe(imported)
      expect(parsed.value.audioStreams[0]).not.toBe(imported.audioStreams[0])
    }
  })

  it.each([
    { ...imported, canonicalPath: '/private/clip.mp4' },
    { ...imported, rawMetadata: { secret: true } },
    { ...imported, audioStreams: [{ ...imported.audioStreams[0], path: '/private/audio' }] },
    { ...imported, profile: undefined }
  ])('rejects imported DTOs with unknown or explicitly undefined keys', (value) => {
    expect(parseImportedVideoResult({ ok: true, value })).toBeNull()
  })

  it('requires strict ISO recent dates and rejects unknown recent keys', () => {
    const recent = {
      id: imported.recentId,
      filename: imported.filename,
      durationSeconds: 1,
      width: 16,
      height: 16,
      available: true,
      lastOpenedAt: '2026-08-09T00:00:00.000Z'
    }

    expect(parseRecentVideosResult({ ok: true, value: [recent] })).toEqual({
      ok: true,
      value: [recent]
    })
    expect(
      parseRecentVideosResult({
        ok: true,
        value: [{ ...recent, lastOpenedAt: '2026-08-09' }]
      })
    ).toBeNull()
    expect(
      parseRecentVideosResult({
        ok: true,
        value: [{ ...recent, canonicalPath: '/private/clip.mp4' }]
      })
    ).toBeNull()
  })

  it('derives path-free messages locally from allowlisted error codes', () => {
    expect(
      parseImportedVideoResult({
        ok: false,
        error: { code: 'missing-file', message: '/private/clip.mp4 vanished' }
      })
    ).toEqual({
      ok: false,
      error: {
        code: 'missing-file',
        message: 'The selected video is no longer available.'
      }
    })
  })

  it('rejects unknown result and error keys', () => {
    expect(
      parseImportedVideoResult({
        ok: false,
        error: { code: 'probe-failed', message: 'failed', stderr: 'raw output' }
      })
    ).toBeNull()
    expect(
      parseVoidMediaResult({
        ok: true,
        value: undefined,
        canonicalPath: '/private/clip.mp4'
      })
    ).toBeNull()
  })
})
