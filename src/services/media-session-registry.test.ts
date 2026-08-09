import { describe, expect, it } from 'vitest'

import { MediaSessionRegistry } from './media-session-registry.js'

const FIRST_ID = '2c05ac72-65d8-4c24-b95b-3a260ce32e7d'
const SECOND_ID = '38c8ef81-9ec4-4446-a473-854b6553ef63'

describe('MediaSessionRegistry', () => {
  it('creates cryptographically shaped, unique opaque session IDs by default', () => {
    const registry = new MediaSessionRegistry()

    const first = registry.create('/private/media/first.mp4')
    const second = registry.create('/private/media/second.mp4')

    expect(first.sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
    )
    expect(second.sessionId).not.toBe(first.sessionId)
    expect(JSON.stringify(first)).not.toContain('/private/media')
  })

  it('returns an immutable media URL descriptor and resolves its known canonical path', () => {
    const registry = new MediaSessionRegistry({ randomUUID: () => FIRST_ID })
    const canonicalPath = '/canonical/video.mp4'

    const descriptor = registry.create(canonicalPath)

    expect(descriptor).toEqual({
      sessionId: FIRST_ID,
      previewUrl: `media://video/${FIRST_ID}`
    })
    expect(Object.isFrozen(descriptor)).toBe(true)
    expect(registry.resolve(FIRST_ID)).toBe(canonicalPath)
  })

  it.each([
    ['unknown UUID', SECOND_ID],
    ['path traversal', '../video.mp4'],
    ['UUID with a suffix', `${FIRST_ID}/video.mp4`],
    ['non-v4 UUID', '2c05ac72-65d8-1c24-b95b-3a260ce32e7d'],
    ['uppercase UUID', FIRST_ID.toUpperCase()]
  ])('rejects an %s before path resolution', (_, sessionId) => {
    const registry = new MediaSessionRegistry({ randomUUID: () => FIRST_ID })
    registry.create('/canonical/video.mp4')

    expect(registry.resolve(sessionId)).toBeNull()
  })

  it('clears every active session', () => {
    const ids = [FIRST_ID, SECOND_ID]
    const registry = new MediaSessionRegistry({ randomUUID: () => ids.shift() ?? FIRST_ID })
    registry.create('/canonical/first.mp4')
    registry.create('/canonical/second.mp4')

    registry.clear()

    expect(registry.resolve(FIRST_ID)).toBeNull()
    expect(registry.resolve(SECOND_ID)).toBeNull()
  })

  it('removes one active session idempotently without affecting others', () => {
    const ids = [FIRST_ID, SECOND_ID]
    const registry = new MediaSessionRegistry({ randomUUID: () => ids.shift() ?? FIRST_ID })
    registry.create('/canonical/first.mp4')
    registry.create('/canonical/second.mp4')

    expect(registry.remove(FIRST_ID)).toBe(true)
    expect(registry.remove(FIRST_ID)).toBe(false)
    expect(registry.remove('../invalid')).toBe(false)
    expect(registry.resolve(FIRST_ID)).toBeNull()
    expect(registry.resolve(SECOND_ID)).toBe('/canonical/second.mp4')
  })

  it('rejects invalid injected IDs and empty canonical paths', () => {
    expect(() =>
      new MediaSessionRegistry({ randomUUID: () => 'predictable' }).create('/video.mp4')
    ).toThrow('UUID generator returned an invalid session identifier')
    expect(() => new MediaSessionRegistry({ randomUUID: () => FIRST_ID }).create('')).toThrow(
      'canonical path must not be empty'
    )
  })
})
