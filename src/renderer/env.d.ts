/// <reference types="vite/client" />

import type { DesktopApi } from '@shared/app'

declare global {
  interface Window {
    readonly desktopApi: DesktopApi
  }
}

export {}
