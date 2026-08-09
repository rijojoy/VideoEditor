import { describe, expect, expectTypeOf, it } from 'vitest'

import type { LocalAiCapability } from '../ai/index.js'
import type { FfmpegCapability } from '../ffmpeg/index.js'
import type { DesktopServicesCapability } from '../services/index.js'
import type { SubtitlesCapability } from '../subtitle/index.js'
import type { TranslationCapability } from '../translation/index.js'
import type { BackgroundWorkersCapability } from '../workers/index.js'
import { DOMAIN_CAPABILITIES, type DomainCapability } from './domain.js'

const expectedCapabilities: readonly DomainCapability[] = [
  'desktop-services',
  'background-workers',
  'ffmpeg',
  'local-ai',
  'subtitles',
  'translation'
]

describe('DOMAIN_CAPABILITIES', () => {
  it('enumerates only the deferred processing boundaries', () => {
    expect(DOMAIN_CAPABILITIES).toEqual(expectedCapabilities)
  })

  it('exposes a precise type from every deferred domain entry point', () => {
    expectTypeOf<DesktopServicesCapability>().toEqualTypeOf<'desktop-services'>()
    expectTypeOf<BackgroundWorkersCapability>().toEqualTypeOf<'background-workers'>()
    expectTypeOf<FfmpegCapability>().toEqualTypeOf<'ffmpeg'>()
    expectTypeOf<LocalAiCapability>().toEqualTypeOf<'local-ai'>()
    expectTypeOf<SubtitlesCapability>().toEqualTypeOf<'subtitles'>()
    expectTypeOf<TranslationCapability>().toEqualTypeOf<'translation'>()
  })

  it.each([
    ['background workers', () => import('../workers/index.js')],
    ['local AI', () => import('../ai/index.js')],
    ['subtitles', () => import('../subtitle/index.js')],
    ['translation', () => import('../translation/index.js')],
    ['runtime-neutral utilities', () => import('../utils/index.js')]
  ])(
    'imports the %s boundary without runtime exports or initialization',
    async (_, loadBoundary) => {
      const boundary = await loadBoundary()

      expect(Object.keys(boundary)).toEqual([])
    }
  )

  it('exposes only the public desktop service operations', async () => {
    const boundary = await import('../services/index.js')

    expect(Object.keys(boundary).sort()).toEqual([
      'MediaImportService',
      'MediaSessionRegistry',
      'RecentVideoRepository',
      'createRecentVideoRepository'
    ])
  })

  it('exposes only the public FFmpeg runtime operations', async () => {
    const boundary = await import('../ffmpeg/index.js')

    expect(Object.keys(boundary).sort()).toEqual([
      'FFPROBE_MAX_OUTPUT_BYTES',
      'FFPROBE_TIMEOUT_MS',
      'normalizeProbeOutput',
      'parseFrameRate',
      'probeVideo',
      'resolveFfprobePath'
    ])
  })
})
