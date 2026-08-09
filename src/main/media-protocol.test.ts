/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/require-await */
import { describe, expect, it, vi } from 'vitest'

import {
  createMediaProtocolHandler,
  registerMediaProtocol,
  registerMediaScheme,
  type MediaProtocolDependencies
} from './media-protocol.js'

const sessionId = '20000000-0000-4000-8000-000000000002'

const createDependencies = (
  overrides: Partial<MediaProtocolDependencies> = {}
): MediaProtocolDependencies => ({
  resolveSession: vi.fn(() => '/private/canonical/clip.mp4'),
  fetchFile: vi.fn(async () => new Response('video', { status: 206 })),
  getFileSize: vi.fn(async () => 10),
  toFileUrl: vi.fn(() => 'file:///private/canonical/clip.mp4'),
  ...overrides
})

describe('registerMediaScheme', () => {
  it('registers a secure standard stream-capable fetch scheme', () => {
    const registerSchemesAsPrivileged = vi.fn()

    registerMediaScheme({ registerSchemesAsPrivileged })

    expect(registerSchemesAsPrivileged).toHaveBeenCalledWith([
      {
        scheme: 'media',
        privileges: {
          standard: true,
          secure: true,
          supportFetchAPI: true,
          stream: true,
          corsEnabled: false
        }
      }
    ])
  })
})

describe('registerMediaProtocol', () => {
  it('returns idempotent cleanup for a successful handler registration', () => {
    const registrar = { handle: vi.fn(), unhandle: vi.fn() }
    const handler = vi.fn()

    const cleanup = registerMediaProtocol(registrar, handler)
    cleanup()
    cleanup()

    expect(registrar.handle).toHaveBeenCalledWith('media', handler)
    expect(registrar.unhandle).toHaveBeenCalledTimes(1)
  })

  it('does not unhandle a pre-existing handler when registration throws', () => {
    const registrar = {
      handle: vi.fn(() => {
        throw new Error('registration failed')
      }),
      unhandle: vi.fn()
    }

    expect(() => registerMediaProtocol(registrar, vi.fn())).toThrow('registration failed')
    expect(registrar.unhandle).not.toHaveBeenCalled()
  })
})

describe('createMediaProtocolHandler', () => {
  it.each(['GET', 'HEAD'])(
    'streams authorized %s requests and preserves headers',
    async (method) => {
      const dependencies = createDependencies()
      const handler = createMediaProtocolHandler(dependencies)
      const headers = new Headers({ Range: 'bytes=2-4', 'If-Range': '"etag"' })

      const response = await handler(new Request(`media://video/${sessionId}`, { method, headers }))

      expect(response.status).toBe(206)
      expect(dependencies.fetchFile).toHaveBeenCalledWith(
        'file:///private/canonical/clip.mp4',
        expect.objectContaining({ method, headers: expect.any(Headers) })
      )
      const forwarded = vi.mocked(dependencies.fetchFile).mock.calls[0]?.[1]?.headers
      expect(new Headers(forwarded).get('range')).toBe('bytes=2-4')
      expect(new Headers(forwarded).get('if-range')).toBe('"etag"')
    }
  )

  it('streams a byte range when the file fetcher ignores Range', async () => {
    const bytes = new TextEncoder().encode('0123456789')
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response(bytes, {
            status: 200,
            headers: { 'content-length': '10', 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, {
        headers: { range: 'bytes=2-4' }
      })
    )

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 2-4/10')
    expect(response.headers.get('content-length')).toBe('3')
    expect(await response.text()).toBe('234')
  })

  it.each([
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=7-', '789', 'bytes 7-9/10']
  ])('supports %s fallback ranges', async (range, expectedBody, expectedContentRange) => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response('0123456789', {
            status: 200,
            headers: { 'content-length': '10', 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, { headers: { range } })
    )

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(expectedContentRange)
    expect(await response.text()).toBe(expectedBody)
  })

  it('keeps an upstream If-Range mismatch as a full 200 response', async () => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response('0123456789', {
            status: 200,
            headers: { 'content-length': '10', 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, {
        headers: { range: 'bytes=2-4', 'if-range': '"stale"' }
      })
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-range')).toBeNull()
    expect(await response.text()).toBe('0123456789')
  })

  it('returns 416 for an unsatisfiable byte range ignored by the file fetcher', async () => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response('0123456789', {
            status: 200,
            headers: { 'content-length': '10', 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, {
        headers: { range: 'bytes=100-' }
      })
    )

    expect(response.status).toBe(416)
    expect(response.body).toBeNull()
    expect(response.headers.get('content-range')).toBe('bytes */10')
  })

  it('rebuilds HEAD responses as bodyless with local content headers', async () => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response(null, {
            status: 200,
            headers: { 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, { method: 'HEAD' })
    )

    expect(response.body).toBeNull()
    expect(response.headers.get('content-length')).toBe('10')
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
  })

  it('makes HEAD Range match GET range status and headers with a null body', async () => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response(null, {
            status: 200,
            headers: { 'content-type': 'video/mp4' }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, {
        method: 'HEAD',
        headers: { range: 'bytes=2-4' }
      })
    )

    expect(response.status).toBe(206)
    expect(response.body).toBeNull()
    expect(response.headers.get('content-range')).toBe('bytes 2-4/10')
    expect(response.headers.get('content-length')).toBe('3')
  })

  it('preserves upstream HEAD 206 range headers exactly with a null body', async () => {
    const dependencies = createDependencies({
      fetchFile: vi.fn(
        async () =>
          new Response(null, {
            status: 206,
            headers: {
              'content-type': 'video/mp4',
              'content-range': 'bytes 2-4/10',
              'content-length': '3'
            }
          })
      )
    })

    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, {
        method: 'HEAD',
        headers: { range: 'bytes=2-4' }
      })
    )

    expect(response.status).toBe(206)
    expect(response.body).toBeNull()
    expect(response.headers.get('content-range')).toBe('bytes 2-4/10')
    expect(response.headers.get('content-length')).toBe('3')
  })

  it('rejects unsupported methods before resolving a session', async () => {
    const dependencies = createDependencies()
    const response = await createMediaProtocolHandler(dependencies)(
      new Request(`media://video/${sessionId}`, { method: 'POST' })
    )

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('GET, HEAD')
    expect(dependencies.resolveSession).not.toHaveBeenCalled()
  })

  it.each([
    `media://other/${sessionId}`,
    `media://video/${sessionId}/extra`,
    `media://video/${sessionId}?path=/private/file`,
    `media://video/${sessionId}?`,
    `media://video/${sessionId}#fragment`,
    'media://video/not-a-session',
    'media://video/%32%30%30%30%30%30%30%30-0000-4000-8000-000000000002',
    `media://video/${sessionId}%2Fextra`,
    `media://video:123/${sessionId}`
  ])('rejects malformed URLs: %s', async (url) => {
    const dependencies = createDependencies()
    const response = await createMediaProtocolHandler(dependencies)(new Request(url))

    expect(response.status).toBe(400)
    expect(dependencies.resolveSession).not.toHaveBeenCalled()
  })

  it('rejects credential-bearing URLs before session resolution', async () => {
    const dependencies = createDependencies()
    const request = new Request(`media://video/${sessionId}`)
    Object.defineProperty(request, 'url', {
      value: `media://user:secret@video/${sessionId}`
    })

    const response = await createMediaProtocolHandler(dependencies)(request)

    expect(response.status).toBe(400)
    expect(dependencies.resolveSession).not.toHaveBeenCalled()
  })

  it('returns 404 for unknown sessions', async () => {
    const response = await createMediaProtocolHandler(
      createDependencies({ resolveSession: vi.fn(() => null) })
    )(new Request(`media://video/${sessionId}`))

    expect(response.status).toBe(404)
  })

  it('returns path-free 403 when session resolution is denied', async () => {
    const secret = '/private/canonical/clip.mp4'
    const response = await createMediaProtocolHandler(
      createDependencies({
        resolveSession: vi.fn(() => {
          throw new Error(secret)
        })
      })
    )(new Request(`media://video/${sessionId}`))

    expect(response.status).toBe(403)
    expect(await response.text()).not.toContain(secret)
  })

  it.each([
    ['HEAD', 404, createDependencies({ resolveSession: vi.fn(() => null) })],
    [
      'HEAD',
      403,
      createDependencies({
        fetchFile: vi.fn(async () => {
          throw new Error('/private/canonical/clip.mp4')
        })
      })
    ]
  ] as const)(
    'returns bodyless local %s errors with status %s',
    async (method, status, dependencies) => {
      const response = await createMediaProtocolHandler(dependencies)(
        new Request(`media://video/${sessionId}`, { method })
      )

      expect(response.status).toBe(status)
      expect(response.body).toBeNull()
      expect(await response.text()).toBe('')
    }
  )
})
