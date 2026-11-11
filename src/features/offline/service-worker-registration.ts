/**
 * Registration of the service worker and follow-up of its versions. Exposes
 * `registerServiceWorker` and the minimal shapes of the browser objects it relies on, so
 * that the rules below run in unit tests against a fake `navigator.serviceWorker`.
 *
 * Update strategy: a new version never replaces the one in use by itself. The browser
 * downloads it in the background and keeps it aside ("waiting") while the page goes on
 * with the version it started with; the caller is told, and the new version takes over
 * only when the caller asks for it, on behalf of the user. The page is then reloaded
 * once, when the new version is active.
 *
 * This module shows no message and touches no global: messages and the actual page
 * reload belong to the caller (`offline-support.ts`).
 */

/**
 * Message the generated service worker obeys by taking over at once instead of waiting
 * for every tab of the application to be closed (Workbox convention).
 */
const SKIP_WAITING_MESSAGE = { type: 'SKIP_WAITING' };

/** The part of a browser `ServiceWorker` used here: one version of the cached build. */
export interface ServiceWorkerLike {
  /**
   * Where the version stands: `installing` while it downloads the build, `installed`
   * once it is complete (and waits, when a previous version is in use), `activating`
   * then `activated` once it serves the application, `redundant` when it is discarded.
   */
  readonly state: ServiceWorkerState;
  /**
   * Sends a message to the version.
   *
   * @param message - Structured-cloneable value.
   */
  postMessage(message: unknown): void;
  /**
   * Listens to the changes of {@link ServiceWorkerLike.state}.
   *
   * @param type - Name of the event.
   * @param listener - Called after each change.
   */
  addEventListener(type: 'statechange', listener: () => void): void;
}

/** The part of a browser `ServiceWorkerRegistration` used here. */
export interface ServiceWorkerRegistrationLike {
  /** Version being downloaded, if any. */
  readonly installing: ServiceWorkerLike | null;
  /** Version downloaded and kept aside while the active one is in use, if any. */
  readonly waiting: ServiceWorkerLike | null;
  /** Version that serves the application, if any. */
  readonly active: ServiceWorkerLike | null;
  /**
   * Listens to the arrival of a version: it is then in `installing`.
   *
   * @param type - Name of the event.
   * @param listener - Called when the browser starts to download a version.
   */
  addEventListener(type: 'updatefound', listener: () => void): void;
}

/** The part of `navigator.serviceWorker` used here. */
export interface ServiceWorkerContainerLike {
  /**
   * Registers a service worker script, or finds its existing registration.
   *
   * @param scriptUrl - URL of the script.
   * @param options - `scope`: URL path the service worker controls.
   * @returns The registration.
   * @throws Error (rejected promise) when the browser refuses: script unreachable or
   *   invalid, storage blocked, insecure origin.
   */
  register(
    scriptUrl: string,
    options: { readonly scope: string },
  ): Promise<ServiceWorkerRegistrationLike>;
}

/** What {@link registerServiceWorker} needs and reports. */
export interface ServiceWorkerRegistrationOptions {
  /** Service worker entry point of the browser, `navigator.serviceWorker`. */
  readonly container: ServiceWorkerContainerLike;
  /** URL of the service worker script, for instance "/voxel-studio/sw.js". */
  readonly scriptUrl: string;
  /** URL path the service worker controls, for instance "/voxel-studio/". */
  readonly scope: string;
  /**
   * Called when the build is cached for the first time and its service worker is
   * active: from now on the application reloads without network.
   */
  readonly onOfflineReady: () => void;
  /**
   * Called when a new version is downloaded while a previous one exists. Nothing
   * changes for the running page until `applyUpdate` is called: it lets the new version
   * take over, then reloads the page once. Call `applyUpdate` only on a user action.
   */
  readonly onUpdateAvailable: (applyUpdate: () => void) => void;
  /** Reloads the page. Called only as a consequence of `applyUpdate`. */
  readonly reload: () => void;
}

/**
 * Registers the service worker of the application and reports what happens to its
 * versions: the first one becoming active, and later ones waiting to replace it. Covers
 * versions that arrived before the call (downloaded during a previous visit, or by
 * another tab) as well as those that arrive while the page is open.
 *
 * @param options - See {@link ServiceWorkerRegistrationOptions}.
 * @returns A promise resolved once the registration is done and watched; versions are
 *   reported later, through the callbacks.
 * @throws Error (rejected promise) when the browser refuses the registration. The
 *   application works without it, only not offline.
 * @remarks Asks the browser to download and cache the build. Never activates a waiting
 *   version nor reloads the page unless `applyUpdate` was called.
 */
export async function registerServiceWorker(
  options: ServiceWorkerRegistrationOptions,
): Promise<void> {
  const { container, scriptUrl, scope, onOfflineReady, onUpdateAvailable, reload } =
    options;
  const registration = await container.register(scriptUrl, { scope });

  const applyUpdate = (): void => {
    const { waiting } = registration;
    if (waiting === null) {
      // Nothing waits any more: another tab already let the new version take over, or
      // no page was using the previous one. Reloading is all that is left to do.
      reload();
      return;
    }
    waiting.addEventListener('statechange', () => {
      // Reload when the new version serves the application, and also if the browser
      // discards it (replaced by a newer one): the user asked for a reload, and the next
      // page load reports whichever version waits then.
      if (waiting.state === 'activated' || waiting.state === 'redundant') reload();
    });
    waiting.postMessage(SKIP_WAITING_MESSAGE);
  };

  // The browser may announce a version this function already found on the registration.
  const followed = new WeakSet<ServiceWorkerLike>();

  const follow = (version: ServiceWorkerLike): void => {
    if (followed.has(version)) return;
    followed.add(version);
    // A version that arrives while another one is active is an update of it; otherwise
    // it is the very first one, which becomes active without waiting.
    const isUpdate = registration.active !== null;
    // Each state is entered once, so each version is reported once at most.
    const report = (): void => {
      if (isUpdate && version.state === 'installed') onUpdateAvailable(applyUpdate);
      else if (!isUpdate && version.state === 'activated') onOfflineReady();
    };
    report();
    version.addEventListener('statechange', report);
  };

  if (registration.waiting !== null) follow(registration.waiting);
  if (registration.installing !== null) follow(registration.installing);
  registration.addEventListener('updatefound', () => {
    if (registration.installing !== null) follow(registration.installing);
  });
}
