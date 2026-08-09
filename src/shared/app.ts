/// <reference types="node" />

import type { ImportedVideo, MediaResult, RecentVideo } from './media.js'

export interface AppInfo {
  readonly name: string
  readonly version: string
  readonly platform: NodeJS.Platform
}

export interface DesktopApi {
  getAppInfo(): Promise<AppInfo>
  browseVideo(): Promise<MediaResult<ImportedVideo>>
  importDroppedFile(file: File): Promise<MediaResult<ImportedVideo>>
  listRecentVideos(): Promise<MediaResult<readonly RecentVideo[]>>
  openRecentVideo(id: string): Promise<MediaResult<ImportedVideo>>
  removeRecentVideo(id: string): Promise<MediaResult<void>>
}

export const APP_INFO_CHANNEL = 'app:get-info'
