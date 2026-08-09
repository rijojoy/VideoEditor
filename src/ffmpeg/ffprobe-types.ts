export type UnknownRecord = Readonly<Record<string, unknown>>

export const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0

export const toFiniteNumber = (value: unknown): number | null => {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return null
  }

  if (typeof value === 'string' && value.trim().length === 0) {
    return null
  }

  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

export const toPositiveNumber = (value: unknown): number | null => {
  const number = toFiniteNumber(value)
  return number !== null && number > 0 ? number : null
}

export const toNonNegativeInteger = (value: unknown): number | null => {
  const number = toFiniteNumber(value)
  return number !== null && Number.isSafeInteger(number) && number >= 0 ? number : null
}

export const toPositiveInteger = (value: unknown): number | null => {
  const number = toFiniteNumber(value)
  return number !== null && Number.isSafeInteger(number) && number > 0 ? number : null
}
