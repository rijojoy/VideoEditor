export type { DesktopServicesCapability } from '../shared/domain.js'
export { MediaImportService, type MediaImportServiceOptions } from './media-import-service.js'
export {
  MediaSessionRegistry,
  type MediaSessionDescriptor,
  type MediaSessionRegistryOptions
} from './media-session-registry.js'
export {
  RecentVideoRepository,
  createRecentVideoRepository,
  type RecentVideoFileHandle,
  type RecentVideoFileSystem,
  type RecentVideoRecord,
  type RecentVideoRepositoryOptions,
  type RecentVideoUpsert
} from './recent-video-repository.js'
