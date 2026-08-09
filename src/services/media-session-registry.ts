import { randomUUID } from 'node:crypto'

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

export interface MediaSessionDescriptor {
  readonly sessionId: string
  readonly previewUrl: string
}

export interface MediaSessionRegistryOptions {
  readonly randomUUID?: () => string
}

export class MediaSessionRegistry {
  readonly #randomUUID: () => string
  readonly #sessions = new Map<string, string>()

  constructor({ randomUUID: generateUuid = randomUUID }: MediaSessionRegistryOptions = {}) {
    this.#randomUUID = generateUuid
  }

  create(canonicalPath: string): MediaSessionDescriptor {
    if (canonicalPath.length === 0) {
      throw new Error('canonical path must not be empty')
    }

    const sessionId = this.#randomUUID()
    if (!UUID_V4_PATTERN.test(sessionId)) {
      throw new Error('UUID generator returned an invalid session identifier')
    }
    if (this.#sessions.has(sessionId)) {
      throw new Error('UUID generator returned a duplicate session identifier')
    }

    this.#sessions.set(sessionId, canonicalPath)
    return Object.freeze({
      sessionId,
      previewUrl: `media://video/${sessionId}`
    })
  }

  resolve(sessionId: string): string | null {
    if (!UUID_V4_PATTERN.test(sessionId)) {
      return null
    }
    return this.#sessions.get(sessionId) ?? null
  }

  remove(sessionId: string): boolean {
    return UUID_V4_PATTERN.test(sessionId) && this.#sessions.delete(sessionId)
  }

  clear(): void {
    this.#sessions.clear()
  }
}
