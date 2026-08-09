const MEDIA_SCHEME = 'media'
const MEDIA_HOST = 'video'
const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export interface MediaSchemeRegistrar {
  registerSchemesAsPrivileged(
    schemes: {
      readonly scheme: string
      readonly privileges: {
        readonly standard: boolean
        readonly secure: boolean
        readonly supportFetchAPI: boolean
        readonly stream: boolean
        readonly corsEnabled: boolean
      }
    }[]
  ): void
}

export interface MediaProtocolDependencies {
  readonly resolveSession: (sessionId: string) => string | null
  readonly fetchFile: (
    url: string,
    init: { readonly method: 'GET' | 'HEAD'; readonly headers: Headers }
  ) => Promise<Response>
  readonly getFileSize: (canonicalPath: string) => Promise<number>
  readonly toFileUrl: (canonicalPath: string) => string
}

export type MediaProtocolHandler = (request: Request) => Promise<Response>

export interface MediaProtocolRegistrar {
  handle(scheme: string, handler: MediaProtocolHandler): void
  unhandle(scheme: string): void
}

const errorResponse = (
  status: number,
  message: string,
  method: string,
  headers?: Headers | Readonly<Record<string, string>>
): Response =>
  new Response(method === 'HEAD' ? null : message, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      ...Object.fromEntries(new Headers(headers))
    }
  })

export const registerMediaScheme = (registrar: MediaSchemeRegistrar): void => {
  registrar.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: false
      }
    }
  ])
}

export const registerMediaProtocol = (
  registrar: MediaProtocolRegistrar,
  handler: MediaProtocolHandler
): (() => void) => {
  registrar.handle(MEDIA_SCHEME, handler)

  let cleaned = false
  return () => {
    if (cleaned) {
      return
    }
    cleaned = true
    registrar.unhandle(MEDIA_SCHEME)
  }
}

const getSessionId = (requestUrl: string): string | null => {
  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    return null
  }

  if (
    requestUrl.includes('?') ||
    requestUrl.includes('#') ||
    url.protocol !== `${MEDIA_SCHEME}:` ||
    url.hostname !== MEDIA_HOST ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return null
  }

  const pathParts = url.pathname.split('/')
  const sessionId = pathParts.length === 2 ? pathParts[1] : undefined
  return sessionId !== undefined && SESSION_ID_PATTERN.test(sessionId) ? sessionId : null
}

interface ByteRange {
  readonly start: number
  readonly end: number
}

const parseByteRange = (value: string, totalBytes: number): ByteRange | null => {
  const match = /^bytes=(\d*)-(\d*)$/u.exec(value.trim())
  if (match === null || (match[1] === '' && match[2] === '')) {
    return null
  }
  const first = match[1] ?? ''
  const second = match[2] ?? ''
  if (first === '') {
    const suffixLength = Number(second)
    return Number.isSafeInteger(suffixLength) && suffixLength > 0
      ? { start: Math.max(0, totalBytes - suffixLength), end: totalBytes - 1 }
      : null
  }
  const start = Number(first)
  const requestedEnd = second === '' ? totalBytes - 1 : Number(second)
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= totalBytes ||
    requestedEnd < start
  ) {
    return null
  }
  return { start, end: Math.min(requestedEnd, totalBytes - 1) }
}

const createRangeStream = (
  body: ReadableStream<Uint8Array>,
  range: ByteRange
): ReadableStream<Uint8Array> => {
  const reader = body.getReader()
  let offset = 0
  let closed = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (!closed) {
        const result = await reader.read()
        if (result.done) {
          closed = true
          controller.close()
          return
        }
        const chunk = result.value
        const chunkStart = offset
        const chunkEnd = offset + chunk.byteLength - 1
        offset += chunk.byteLength
        if (chunkEnd < range.start) {
          continue
        }
        const localStart = Math.max(0, range.start - chunkStart)
        const localEnd = Math.min(chunk.byteLength, range.end - chunkStart + 1)
        if (localEnd > localStart) {
          controller.enqueue(chunk.subarray(localStart, localEnd))
        }
        if (chunkEnd >= range.end) {
          closed = true
          await reader.cancel()
          controller.close()
        }
        return
      }
    },
    cancel(reason) {
      closed = true
      return reader.cancel(reason)
    }
  })
}

const applyRangeFallback = (
  response: Response,
  rangeHeader: string | null,
  knownTotalBytes: number | null,
  hasIfRange: boolean
): Response => {
  if (rangeHeader === null || response.status !== 200 || hasIfRange) {
    return response
  }
  const contentLength = response.headers.get('content-length')
  const totalBytes = knownTotalBytes ?? (contentLength === null ? NaN : Number(contentLength))
  const range =
    Number.isSafeInteger(totalBytes) && totalBytes > 0
      ? parseByteRange(rangeHeader, totalBytes)
      : null
  if (range === null || response.body === null) {
    return new Response(null, {
      status: 416,
      headers: {
        'accept-ranges': 'bytes',
        'content-range': Number.isSafeInteger(totalBytes)
          ? `bytes */${String(totalBytes)}`
          : 'bytes */*'
      }
    })
  }

  const headers = new Headers(response.headers)
  headers.set('accept-ranges', 'bytes')
  headers.set(
    'content-range',
    `bytes ${String(range.start)}-${String(range.end)}/${String(totalBytes)}`
  )
  headers.set('content-length', String(range.end - range.start + 1))
  return new Response(createRangeStream(response.body, range), {
    status: 206,
    headers
  })
}

const unsatisfiableRangeResponse = (totalBytes: number): Response =>
  new Response(null, {
    status: 416,
    headers: {
      'accept-ranges': 'bytes',
      'content-range': `bytes */${String(totalBytes)}`
    }
  })

export const createMediaProtocolHandler =
  (dependencies: MediaProtocolDependencies): MediaProtocolHandler =>
  async (request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse(405, 'Method not allowed.', request.method, {
        allow: 'GET, HEAD'
      })
    }

    const sessionId = getSessionId(request.url)
    if (sessionId === null) {
      return errorResponse(400, 'Invalid media request.', request.method)
    }

    let canonicalPath: string | null
    try {
      canonicalPath = dependencies.resolveSession(sessionId)
    } catch {
      return errorResponse(403, 'Media access denied.', request.method)
    }
    if (canonicalPath === null) {
      return errorResponse(404, 'Media session not found.', request.method)
    }

    try {
      const rangeHeader = request.headers.get('range')
      const totalBytes =
        request.method === 'HEAD' || rangeHeader !== null
          ? await dependencies.getFileSize(canonicalPath)
          : null
      if (
        rangeHeader !== null &&
        (totalBytes === null ||
          !Number.isSafeInteger(totalBytes) ||
          totalBytes <= 0 ||
          parseByteRange(rangeHeader, totalBytes) === null)
      ) {
        return unsatisfiableRangeResponse(totalBytes ?? 0)
      }
      const response = await dependencies.fetchFile(dependencies.toFileUrl(canonicalPath), {
        method: request.method,
        headers: new Headers(request.headers)
      })
      if (request.method === 'HEAD') {
        const headers = new Headers(response.headers)
        headers.set('accept-ranges', 'bytes')
        if (response.status !== 200) {
          return new Response(null, { status: response.status, headers })
        }
        const hasIfRange = request.headers.has('if-range')
        const range =
          rangeHeader === null || totalBytes === null
            ? null
            : parseByteRange(rangeHeader, totalBytes)
        if (range !== null && !hasIfRange) {
          headers.set(
            'content-range',
            `bytes ${String(range.start)}-${String(range.end)}/${String(totalBytes)}`
          )
          headers.set('content-length', String(range.end - range.start + 1))
          return new Response(null, { status: 206, headers })
        }
        headers.set('content-length', String(totalBytes ?? 0))
        return new Response(null, { status: response.status, headers })
      }
      return applyRangeFallback(response, rangeHeader, totalBytes, request.headers.has('if-range'))
    } catch {
      return errorResponse(403, 'Media access denied.', request.method)
    }
  }
