import { describe, expect, it } from 'vitest'

import {
  DEVELOPMENT_RENDERER_HMR_ENDPOINT,
  PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY,
  createDevelopmentCspNonce,
  createDevelopmentRendererContentSecurityPolicy,
  transformRendererContentSecurityPolicy
} from './renderer-csp.js'

describe('renderer CSP', () => {
  it('allows only the media scheme as a media source in production', () => {
    const mediaDirectives = PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY.split('; ').filter(
      (directive) => directive.startsWith('media-src')
    )

    expect(mediaDirectives).toEqual(['media-src media:'])
  })

  it('creates a fresh cryptographically random nonce', () => {
    const firstNonce = createDevelopmentCspNonce()
    const secondNonce = createDevelopmentCspNonce()

    expect(firstNonce).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(secondNonce).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(secondNonce).not.toBe(firstNonce)
  })

  it('allows only the configured local HMR websocket endpoint in development', () => {
    const policy = createDevelopmentRendererContentSecurityPolicy('test-nonce')
    const connectDirective = policy
      .split('; ')
      .find((directive) => directive.startsWith('connect-src'))

    expect(connectDirective).toBe(`connect-src 'self' ${DEVELOPMENT_RENDERER_HMR_ENDPOINT}`)
  })

  it('keeps nonce-bearing development policies restricted to media scheme playback', () => {
    const policy = createDevelopmentRendererContentSecurityPolicy('test-nonce')

    expect(policy).toContain("script-src 'self' 'nonce-test-nonce'")
    expect(policy).toContain("style-src 'self' 'nonce-test-nonce'")
    expect(policy.split('; ').filter((directive) => directive.startsWith('media-src'))).toEqual([
      'media-src media:'
    ])
  })

  it('replaces the production source policy', () => {
    const developmentPolicy = createDevelopmentRendererContentSecurityPolicy('test-nonce')
    const html = `<meta content="${PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY}" />`

    expect(transformRendererContentSecurityPolicy(html, developmentPolicy)).toBe(
      `<meta content="${developmentPolicy}" />`
    )
  })

  it('fails when the production source policy is absent', () => {
    expect(() =>
      transformRendererContentSecurityPolicy('<html></html>', 'development-policy')
    ).toThrow('Renderer CSP source was not found in index.html.')
  })
})
