import type { AudioStreamMetadata, VideoMetadata } from '../shared/media.js'
import {
  isNonEmptyString,
  isRecord,
  toNonNegativeInteger,
  toPositiveInteger,
  toPositiveNumber,
  type UnknownRecord
} from './ffprobe-types.js'

export interface ProbeFile {
  readonly filename: string
}

const malformedMetadata = (): Error => new Error('malformed ffprobe metadata')

export const parseFrameRate = (value: unknown): number | null => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }

  if (typeof value !== 'string' || value.trim().length === 0) {
    return null
  }

  const parts = value.split('/')
  if (parts.length > 2) {
    return null
  }

  const numerator = Number(parts[0])
  const denominator = parts.length === 2 ? Number(parts[1]) : 1
  const result = numerator / denominator

  return Number.isFinite(result) && result > 0 ? result : null
}

const optionalString = (value: unknown): string | undefined =>
  isNonEmptyString(value) ? value : undefined

const normalizeAudioStream = (stream: UnknownRecord): AudioStreamMetadata | null => {
  if (stream.codec_type !== 'audio') {
    return null
  }

  const index = toNonNegativeInteger(stream.index)
  const codec = optionalString(stream.codec_name)
  const channels = toPositiveInteger(stream.channels)

  if (index === null || codec === undefined || channels === null) {
    return null
  }

  const channelLayout = optionalString(stream.channel_layout)
  const sampleRate = toPositiveInteger(stream.sample_rate)
  const tags = isRecord(stream.tags) ? stream.tags : undefined
  const language = tags === undefined ? undefined : optionalString(tags.language)

  return {
    index,
    codec,
    channels,
    ...(channelLayout === undefined ? {} : { channelLayout }),
    ...(sampleRate === null ? {} : { sampleRate }),
    ...(language === undefined ? {} : { language })
  }
}

const normalizeVideoStream = (
  stream: UnknownRecord
): Omit<VideoMetadata, 'filename' | 'sizeBytes' | 'durationSeconds' | 'audioStreams'> | null => {
  if (stream.codec_type !== 'video') {
    return null
  }

  const width = toPositiveInteger(stream.width)
  const height = toPositiveInteger(stream.height)
  const codec = optionalString(stream.codec_name)
  const fps = parseFrameRate(stream.avg_frame_rate) ?? parseFrameRate(stream.r_frame_rate)

  if (width === null || height === null || codec === undefined || fps === null) {
    return null
  }

  const profile = optionalString(stream.profile)
  return {
    width,
    height,
    fps,
    codec,
    ...(profile === undefined ? {} : { profile })
  }
}

export const normalizeProbeOutput = (value: unknown, file: ProbeFile): VideoMetadata => {
  if (!isRecord(value) || !isRecord(value.format) || !Array.isArray(value.streams)) {
    throw malformedMetadata()
  }

  const durationSeconds = toPositiveNumber(value.format.duration)
  const sizeBytes = toPositiveInteger(value.format.size)
  const streams = value.streams.filter(isRecord)
  const video = streams.map(normalizeVideoStream).find((stream) => stream !== null)

  if (
    !isNonEmptyString(file.filename) ||
    durationSeconds === null ||
    sizeBytes === null ||
    video === undefined
  ) {
    throw malformedMetadata()
  }

  const audioStreams = streams
    .map(normalizeAudioStream)
    .filter((stream) => stream !== null)
    .sort((left, right) => left.index - right.index)

  return {
    filename: file.filename,
    sizeBytes,
    durationSeconds,
    ...video,
    audioStreams
  }
}
