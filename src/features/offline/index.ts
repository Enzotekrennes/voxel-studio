/**
 * Public API of the offline feature: `startOfflineSupport`, which registers the service
 * worker that caches the build and keeps the user informed (available offline, new
 * version ready), the texts of its messages, and the types of its options. The
 * application imports from here only.
 *
 * The build configuration (`vite.config.ts`) imports `./base-path` directly instead:
 * this index pulls in interface code that a Node script cannot load.
 *
 * @module
 */
export {
  OFFLINE_READY_MESSAGE,
  UPDATE_ACTION_LABEL,
  UPDATE_AVAILABLE_MESSAGE,
  startOfflineSupport,
  type OfflineSupportOptions,
} from './offline-support';
export type {
  ServiceWorkerContainerLike,
  ServiceWorkerLike,
  ServiceWorkerRegistrationLike,
} from './service-worker-registration';
