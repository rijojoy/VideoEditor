import { fileURLToPath } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

import {
  DEVELOPMENT_RENDERER_HOST,
  DEVELOPMENT_RENDERER_PORT,
  PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY,
  createDevelopmentCspNonce,
  createDevelopmentRendererContentSecurityPolicy,
  transformRendererContentSecurityPolicy
} from './src/main/renderer-csp.js'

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

const rendererContentSecurityPolicyPlugin = (contentSecurityPolicy: string): Plugin => ({
  name: 'renderer-content-security-policy',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => transformRendererContentSecurityPolicy(html, contentSecurityPolicy)
  }
})

export default defineConfig(({ command }) => {
  const isDevelopment = command === 'serve'
  const developmentCspNonce = isDevelopment ? createDevelopmentCspNonce() : null
  const rendererContentSecurityPolicy =
    developmentCspNonce === null
      ? PRODUCTION_RENDERER_CONTENT_SECURITY_POLICY
      : createDevelopmentRendererContentSecurityPolicy(developmentCspNonce)

  return {
    main: {
      resolve: {
        alias: aliases
      },
      build: {
        externalizeDeps: true,
        rollupOptions: {
          input: {
            index: resolvePath('./src/main/index.ts'),
            lifecycle: resolvePath('./src/main/lifecycle.ts'),
            'media-protocol': resolvePath('./src/main/media-protocol.ts'),
            window: resolvePath('./src/main/window.ts')
          }
        }
      }
    },
    preload: {
      resolve: {
        alias: aliases
      },
      build: {
        externalizeDeps: true,
        rollupOptions: {
          input: {
            index: resolvePath('./src/preload/index.ts')
          },
          output: {
            entryFileNames: 'index.cjs',
            format: 'cjs'
          }
        }
      }
    },
    renderer: {
      root: resolvePath('./src/renderer'),
      plugins: [
        react(),
        tailwindcss(),
        rendererContentSecurityPolicyPlugin(rendererContentSecurityPolicy)
      ],
      resolve: {
        alias: aliases
      },
      ...(developmentCspNonce !== null
        ? {
            html: {
              cspNonce: developmentCspNonce
            },
            server: {
              host: DEVELOPMENT_RENDERER_HOST,
              port: DEVELOPMENT_RENDERER_PORT,
              strictPort: true,
              hmr: {
                protocol: 'ws',
                host: DEVELOPMENT_RENDERER_HOST,
                port: DEVELOPMENT_RENDERER_PORT,
                clientPort: DEVELOPMENT_RENDERER_PORT
              }
            }
          }
        : {}),
      build: {
        rollupOptions: {
          input: resolvePath('./src/renderer/index.html')
        }
      }
    }
  }
})
