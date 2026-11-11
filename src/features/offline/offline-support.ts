/**
 * Offline use of the application, wired to the browser. Exposes `startOfflineSupport`,
 * which registers the service worker that caches the build, tells the user when the
 * application first becomes available offline and when a new version is ready, and
 * reloads the page when the user accepts that version. Also exposes the texts of these
 * messages. The rules themselves (what counts as a new version, when it takes over) live
 * in `service-worker-registration.ts`.
 *
 * Called once by the entry point (`main.tsx`), in production builds only: the
 * development server has no service worker.
 */
import { toast } from '../../components/ui';

import { SERVICE_WORKER_FILE } from './base-path';
import {
  registerServiceWorker,
  type ServiceWorkerContainerLike,
} from './service-worker-registration';

/** Message shown once, when the build is cached for the first time (F10). */
export const OFFLINE_READY_MESSAGE = 'Voxel Studio fonctionne maintenant hors ligne.';

/** Message kept on screen while a new version waits for the user (F10). */
export const UPDATE_AVAILABLE_MESSAGE = 'Nouvelle version disponible.';

/** Button of {@link UPDATE_AVAILABLE_MESSAGE}: switches to the new version. */
export const UPDATE_ACTION_LABEL = 'Recharger';

/** Options of {@link startOfflineSupport}. */
export interface OfflineSupportOptions {
  /**
   * Base path the application is served under, starting and ending with "/": pass
   * `import.meta.env.BASE_URL`. The service worker is registered at this path and
   * controls it.
   */
  readonly basePath: string;
  /**
   * Service worker entry point to use; the one of the browser by default. Pass
   * `undefined` explicitly to run as a browser without service workers.
   */
  readonly container?: ServiceWorkerContainerLike | undefined;
  /** Reloads the page; `window.location.reload()` by default. */
  readonly reload?: () => void;
}

/**
 * Finds the service worker entry point of the browser.
 *
 * @returns `navigator.serviceWorker`, or `undefined` in a browser without service
 *   workers: old browsers, insecure origins, some private browsing modes.
 * @throws DOMException when the browser forbids even reading it, as some do when site
 *   storage is blocked.
 */
function browserContainer(): ServiceWorkerContainerLike | undefined {
  return 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
}

/**
 * Waits for the page to be fully loaded, so that downloading the build into the cache
 * never competes with the first display of the editor.
 *
 * @returns A promise resolved at the `load` event, or at once when it already fired.
 */
function pageLoaded(): Promise<void> {
  if (document.readyState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    window.addEventListener(
      'load',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Makes the application available offline: once the page is loaded, registers the
 * service worker that caches every file of the build, then keeps the user informed.
 *
 * - First time the cache is ready: information message {@link OFFLINE_READY_MESSAGE}.
 * - New version downloaded: message {@link UPDATE_AVAILABLE_MESSAGE}, kept until closed,
 *   with the action {@link UPDATE_ACTION_LABEL}. The running version stays in place until
 *   the user chooses that action; the page then reloads on the new version, and the scene
 *   comes back from the automatic save.
 *
 * @param options - See {@link OfflineSupportOptions}; only `basePath` in the application.
 * @returns A promise resolved once the registration was attempted. Never rejects: in a
 *   browser without service workers, or when the browser refuses the registration, the
 *   application works as usual, only not offline, and the reason is logged.
 * @remarks Registers a service worker, shows messages, may reload the page on a user
 *   action.
 */
export async function startOfflineSupport(options: OfflineSupportOptions): Promise<void> {
  const reload =
    options.reload ??
    ((): void => {
      window.location.reload();
    });

  // Some browsers refuse as soon as `navigator.serviceWorker` is read (storage blocked),
  // others when registering: both end here, as a logged reason and nothing else.
  try {
    // "in": an explicit `undefined` means "no service worker", not "use the default".
    const container = 'container' in options ? options.container : browserContainer();
    if (container === undefined) {
      console.info('Offline mode unavailable: this browser has no service worker.');
      return;
    }
    await pageLoaded();
    await registerServiceWorker({
      container,
      scriptUrl: `${options.basePath}${SERVICE_WORKER_FILE}`,
      scope: options.basePath,
      reload,
      onOfflineReady: () => {
        toast.info(OFFLINE_READY_MESSAGE, { unique: true });
      },
      onUpdateAvailable: (applyUpdate) => {
        toast.info(UPDATE_AVAILABLE_MESSAGE, {
          persistent: true,
          unique: true,
          action: { label: UPDATE_ACTION_LABEL, onSelect: applyUpdate },
        });
      },
    });
  } catch (error) {
    console.warn(
      'Offline mode unavailable: the browser refused the service worker.',
      error,
    );
  }
}
