export type MediaErrorCode =
  | 'cancelled'
  | 'unsupported-file'
  | 'missing-file'
  | 'unreadable-file'
  | 'probe-timeout'
  | 'probe-failed'
  | 'malformed-metadata'
  | 'probe-output-too-large'
  | 'internal-error'

export type MediaResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly error: { readonly code: MediaErrorCode; readonly message: string }
    }

export interface AudioStreamMetadata {
  readonly index: number
  readonly codec: string
  readonly channels: number
  readonly channelLayout?: string
  readonly sampleRate?: number
  readonly language?: string
}

export interface VideoMetadata {
  readonly filename: string
  readonly sizeBytes: number
  readonly durationSeconds: number
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly codec: string
  readonly profile?: string
  readonly audioStreams: readonly AudioStreamMetadata[]
}

export interface ImportedVideo extends VideoMetadata {
  readonly sessionId: string
  readonly recentId: string
  readonly previewUrl: string
}

export interface RecentVideo {
  readonly id: string
  readonly filename: string
  readonly durationSeconds: number
  readonly width: number
  readonly height: number
  readonly available: boolean
  readonly lastOpenedAt: string
}

export const MEDIA_BROWSE_CHANNEL = 'media:browse'
export const MEDIA_DROP_CHANNEL = 'media:drop'
export const MEDIA_LIST_RECENTS_CHANNEL = 'media:list-recents'
export const MEDIA_OPEN_RECENT_CHANNEL = 'media:open-recent'
export const MEDIA_REMOVE_RECENT_CHANNEL = 'media:remove-recent'

const MEDIA_ERROR_CODES: readonly MediaErrorCode[] = [
  'cancelled',
  'unsupported-file',
  'missing-file',
  'unreadable-file',
  'probe-timeout',
  'probe-failed',
  'malformed-metadata',
  'probe-output-too-large',
  'internal-error'
]
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const MEDIA_ERROR_MESSAGES: Readonly<Record<MediaErrorCode, string>> = {
  cancelled: 'Video import was cancelled.',
  'unsupported-file': 'The selected item is not a supported video.',
  'missing-file': 'The selected video is no longer available.',
  'unreadable-file': 'The selected video cannot be read.',
  'probe-timeout': 'Video inspection timed out.',
  'probe-failed': 'Video inspection failed.',
  'malformed-metadata': 'Video metadata is invalid.',
  'probe-output-too-large': 'Video inspection produced too much output.',
  'internal-error': 'Video import could not be completed.'
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPositiveFinite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

const isSafeFilename = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  !value.includes('/') &&
  !value.includes('\\') &&
  !value.includes('\0')

const hasExactKeys = (
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean => {
  const keys = Object.keys(value)
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  )
}

const isStrictIsoDate = (value: unknown): value is string => {
  if (typeof value !== 'string') {
    return false
  }
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value
}

const isMediaErrorCode = (value: unknown): value is MediaErrorCode =>
  typeof value === 'string' && MEDIA_ERROR_CODES.some((code) => code === value)

const parseAudioStream = (value: unknown): AudioStreamMetadata | null => {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      ['index', 'codec', 'channels'],
      ['channelLayout', 'sampleRate', 'language']
    ) ||
    typeof value.index !== 'number' ||
    !Number.isSafeInteger(value.index) ||
    value.index < 0 ||
    typeof value.codec !== 'string' ||
    value.codec.length === 0 ||
    !isPositiveInteger(value.channels) ||
    ('channelLayout' in value &&
      (typeof value.channelLayout !== 'string' || value.channelLayout.length === 0)) ||
    ('language' in value && (typeof value.language !== 'string' || value.language.length === 0)) ||
    ('sampleRate' in value && !isPositiveInteger(value.sampleRate))
  ) {
    return null
  }

  return {
    index: value.index,
    codec: value.codec,
    channels: value.channels,
    ...(typeof value.channelLayout === 'string' ? { channelLayout: value.channelLayout } : {}),
    ...(typeof value.sampleRate === 'number' ? { sampleRate: value.sampleRate } : {}),
    ...(typeof value.language === 'string' ? { language: value.language } : {})
  }
}

const parseImportedVideo = (value: unknown): ImportedVideo | null => {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      [
        'sessionId',
        'recentId',
        'previewUrl',
        'filename',
        'sizeBytes',
        'durationSeconds',
        'width',
        'height',
        'fps',
        'codec',
        'audioStreams'
      ],
      ['profile']
    ) ||
    typeof value.sessionId !== 'string' ||
    !UUID_V4_PATTERN.test(value.sessionId) ||
    typeof value.recentId !== 'string' ||
    !UUID_V4_PATTERN.test(value.recentId) ||
    value.previewUrl !== `media://video/${value.sessionId}` ||
    !isSafeFilename(value.filename) ||
    typeof value.sizeBytes !== 'number' ||
    !Number.isSafeInteger(value.sizeBytes) ||
    value.sizeBytes <= 0 ||
    !isPositiveFinite(value.durationSeconds) ||
    !isPositiveInteger(value.width) ||
    !isPositiveInteger(value.height) ||
    !isPositiveFinite(value.fps) ||
    typeof value.codec !== 'string' ||
    value.codec.length === 0 ||
    ('profile' in value && (typeof value.profile !== 'string' || value.profile.length === 0)) ||
    !Array.isArray(value.audioStreams)
  ) {
    return null
  }
  const audioStreams = value.audioStreams.map(parseAudioStream)
  if (audioStreams.some((stream) => stream === null)) {
    return null
  }

  return {
    sessionId: value.sessionId,
    recentId: value.recentId,
    previewUrl: value.previewUrl,
    filename: value.filename,
    sizeBytes: value.sizeBytes,
    durationSeconds: value.durationSeconds,
    width: value.width,
    height: value.height,
    fps: value.fps,
    codec: value.codec,
    ...(typeof value.profile === 'string' ? { profile: value.profile } : {}),
    audioStreams: audioStreams.filter((stream) => stream !== null)
  }
}

const parseRecentVideo = (value: unknown): RecentVideo | null => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'id',
      'filename',
      'durationSeconds',
      'width',
      'height',
      'available',
      'lastOpenedAt'
    ]) ||
    typeof value.id !== 'string' ||
    !UUID_V4_PATTERN.test(value.id) ||
    !isSafeFilename(value.filename) ||
    !isPositiveFinite(value.durationSeconds) ||
    !isPositiveInteger(value.width) ||
    !isPositiveInteger(value.height) ||
    typeof value.available !== 'boolean' ||
    !isStrictIsoDate(value.lastOpenedAt)
  ) {
    return null
  }
  return {
    id: value.id,
    filename: value.filename,
    durationSeconds: value.durationSeconds,
    width: value.width,
    height: value.height,
    available: value.available,
    lastOpenedAt: value.lastOpenedAt
  }
}

const parseFailure = <T>(value: Readonly<Record<string, unknown>>): MediaResult<T> | null => {
  if (!hasExactKeys(value, ['ok', 'error']) || value.ok !== false || !isRecord(value.error)) {
    return null
  }
  if (
    !hasExactKeys(value.error, ['code', 'message']) ||
    !isMediaErrorCode(value.error.code) ||
    typeof value.error.message !== 'string'
  ) {
    return null
  }
  return {
    ok: false,
    error: {
      code: value.error.code,
      message: MEDIA_ERROR_MESSAGES[value.error.code]
    }
  }
}

const parseResult = <T>(
  value: unknown,
  parseValue: (candidate: unknown) => T | null
): MediaResult<T> | null => {
  if (!isRecord(value)) {
    return null
  }
  if (value.ok === false) {
    return parseFailure(value)
  }
  if (!hasExactKeys(value, ['ok', 'value']) || value.ok !== true) {
    return null
  }
  const parsedValue = parseValue(value.value)
  return parsedValue === null ? null : { ok: true, value: parsedValue }
}

export const parseImportedVideoResult = (value: unknown): MediaResult<ImportedVideo> | null =>
  parseResult(value, parseImportedVideo)

export const parseRecentVideosResult = (
  value: unknown
): MediaResult<readonly RecentVideo[]> | null =>
  parseResult(value, (candidate) => {
    if (!Array.isArray(candidate)) {
      return null
    }
    const parsed = candidate.map(parseRecentVideo)
    return parsed.some((recent) => recent === null)
      ? null
      : parsed.filter((recent) => recent !== null)
  })

export const parseVoidMediaResult = (value: unknown): MediaResult<undefined> | null =>
  parseResult(value, (candidate) => (candidate === undefined ? undefined : null))
