export type DomainCapability =
  'desktop-services' | 'background-workers' | 'ffmpeg' | 'local-ai' | 'subtitles' | 'translation'

export type DesktopServicesCapability = Extract<DomainCapability, 'desktop-services'>
export type BackgroundWorkersCapability = Extract<DomainCapability, 'background-workers'>
export type FfmpegCapability = Extract<DomainCapability, 'ffmpeg'>
export type LocalAiCapability = Extract<DomainCapability, 'local-ai'>
export type SubtitlesCapability = Extract<DomainCapability, 'subtitles'>
export type TranslationCapability = Extract<DomainCapability, 'translation'>

export const DOMAIN_CAPABILITIES: readonly DomainCapability[] = [
  'desktop-services',
  'background-workers',
  'ffmpeg',
  'local-ai',
  'subtitles',
  'translation'
]
