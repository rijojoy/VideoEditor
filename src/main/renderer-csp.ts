import { randomBytes } from 'node:crypto'

export const DEVELOPMENT_RENDERER_HOST = '127.0.0.1'
export const DEVELOPMENT_RENDERER_PORT = 45173
export const DEVELOPMENT_RENDERER_URL = `http://${DEVELOPMENT_RENDERER_HOST}:${String(DEVELOPMENT_RENDERER_PORT)}`
export const DEVELOPMENT_RENDERER_HMR_ENDPOINT = `ws://${DEVELOPMENT_RENDERER_HOST}:${String(DEVELOPMENT_RENDERER_PORT)}`

export const PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  'media-src media:',
  "connect-src 'self'"
].join('; ')

export const createDevelopmentCspNonce = (): string => randomBytes(32).toString('base64')

export const createDevelopmentRendererContentSecurityPolicy = (nonce: string): string => {
  const nonceSource = ` 'nonce-${nonce}'`

  return [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `script-src 'self'${nonceSource}`,
    `style-src 'self'${nonceSource}`,
    "img-src 'self'",
    "font-src 'self'",
    'media-src media:',
    `connect-src 'self' ${DEVELOPMENT_RENDERER_HMR_ENDPOINT}`
  ].join('; ')
}

export const transformRendererContentSecurityPolicy = (
  html: string,
  contentSecurityPolicy: string
): string => {
  if (!html.includes(PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY)) {
    throw new Error('Renderer CSP source was not found in index.html.')
  }

  return html.replace(PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY, contentSecurityPolicy)
}
