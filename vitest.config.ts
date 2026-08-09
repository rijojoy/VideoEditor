import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, defineProject } from 'vitest/config'

const resolvePath = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

const aliases = {
  '@main': resolvePath('./src/main'),
  '@preload': resolvePath('./src/preload'),
  '@renderer': resolvePath('./src/renderer'),
  '@shared': resolvePath('./src/shared'),
  '@services': resolvePath('./src/services'),
  '@workers': resolvePath('./src/workers'),
  '@ffmpeg': resolvePath('./src/ffmpeg'),
  '@ai': resolvePath('./src/ai'),
  '@subtitle': resolvePath('./src/subtitle'),
  '@translation': resolvePath('./src/translation'),
  '@utils': resolvePath('./src/utils')
} as const

const createSharedProjectConfig = () => ({
  plugins: [react()],
  resolve: {
    alias: aliases
  }
})

export default defineConfig({
  ...createSharedProjectConfig(),
  test: {
    projects: [
      defineProject({
        ...createSharedProjectConfig(),
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/{ffmpeg,main,services,shared}/**/*.test.ts']
        }
      }),
      defineProject({
        ...createSharedProjectConfig(),
        test: {
          name: 'renderer',
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.{ts,tsx}'],
          setupFiles: ['src/renderer/test/setup.ts']
        }
      }),
      defineProject({
        ...createSharedProjectConfig(),
        test: {
          name: 'preload',
          environment: 'node',
          include: ['src/preload/**/*.test.ts']
        }
      })
    ]
  }
})
