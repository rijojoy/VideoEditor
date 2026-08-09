import { expect, expectTypeOf, it } from 'vitest'

import type { RendererHook } from './index'

it('defines renderer hooks without prescribing behavior', () => {
  expectTypeOf<RendererHook<string>>().toEqualTypeOf<() => string>()
})

it('imports the renderer hook boundary without runtime exports or initialization', async () => {
  const boundary = await import('./index')

  expect(Object.keys(boundary)).toEqual([])
})
