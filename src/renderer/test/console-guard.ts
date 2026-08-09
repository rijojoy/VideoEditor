type ConsoleLevel = 'error' | 'warn'

interface ExpectedMessage {
  readonly level: ConsoleLevel
  readonly pattern: RegExp
  matched: boolean
}

export interface ConsoleGuard {
  readonly allow: (level: ConsoleLevel, pattern: RegExp) => void
  readonly capture: (level: ConsoleLevel, values: readonly unknown[]) => void
  readonly reset: () => void
  readonly verify: () => void
}

const formatValue = (value: unknown): string => {
  if (value instanceof Error) {
    return value.stack ?? value.message
  }
  return String(value)
}

const matches = (pattern: RegExp, message: string): boolean => {
  pattern.lastIndex = 0
  const matched = pattern.test(message)
  pattern.lastIndex = 0
  return matched
}

export const createConsoleGuard = (): ConsoleGuard => {
  const expected: ExpectedMessage[] = []
  const unexpected: string[] = []

  return {
    allow: (level, pattern) => {
      expected.push({ level, pattern, matched: false })
    },
    capture: (level, values) => {
      const message = values.map(formatValue).join(' ')
      const allowance = expected.find(
        (candidate) => candidate.level === level && matches(candidate.pattern, message)
      )
      if (allowance === undefined) {
        unexpected.push(`console.${level}: ${message}`)
      } else {
        allowance.matched = true
      }
    },
    reset: () => {
      expected.length = 0
      unexpected.length = 0
    },
    verify: () => {
      const missing = expected
        .filter((candidate) => !candidate.matched)
        .map(
          (candidate) =>
            `Expected console.${candidate.level} matching ${candidate.pattern.toString()}`
        )
      const failures = [...unexpected, ...missing]
      if (failures.length > 0) {
        throw new Error(failures.join('\n'))
      }
    }
  }
}
