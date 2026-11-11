/**
 * Fake `navigator.serviceWorker` for the unit tests of the offline feature: a container,
 * its registration and service worker versions whose lifecycle the tests drive step by
 * step. Each step updates the registration first and notifies afterwards, in the order a
 * browser does. Not part of the public API.
 */
import type {
  ServiceWorkerContainerLike,
  ServiceWorkerLike,
  ServiceWorkerRegistrationLike,
} from './service-worker-registration';

/** One version of the service worker; the registration moves it through its states. */
export class FakeServiceWorker implements ServiceWorkerLike {
  /** Current lifecycle state. */
  state: ServiceWorkerState = 'installing';

  /** Messages received through `postMessage`, oldest first. */
  readonly messages: unknown[] = [];

  readonly #listeners: (() => void)[] = [];

  /**
   * Records a message instead of acting on it: the test decides what happens next.
   *
   * @param message - Message sent by the code under test.
   */
  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  /**
   * Registers a listener of the state changes.
   *
   * @param _type - Name of the event; only `statechange` exists here.
   * @param listener - Called after each change.
   */
  addEventListener(_type: 'statechange', listener: () => void): void {
    this.#listeners.push(listener);
  }

  /**
   * Changes the state and notifies the listeners, as the browser does.
   *
   * @param state - New state.
   */
  moveTo(state: ServiceWorkerState): void {
    this.state = state;
    for (const listener of [...this.#listeners]) listener();
  }
}

/** Registration whose versions the test installs and activates by hand. */
export class FakeServiceWorkerRegistration implements ServiceWorkerRegistrationLike {
  /** Version being downloaded. */
  installing: FakeServiceWorker | null = null;

  /** Version downloaded and kept aside. */
  waiting: FakeServiceWorker | null = null;

  /** Version that serves the application. */
  active: FakeServiceWorker | null = null;

  readonly #listeners: (() => void)[] = [];

  /**
   * Registers a listener of the arrival of a version.
   *
   * @param _type - Name of the event; only `updatefound` exists here.
   * @param listener - Called when a download starts.
   */
  addEventListener(_type: 'updatefound', listener: () => void): void {
    this.#listeners.push(listener);
  }

  /** Fires `updatefound`, which a browser does shortly after a download started. */
  announceInstall(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  /**
   * The browser found a new service worker script and starts to download its build.
   *
   * @returns The new version, in `installing`.
   */
  startInstall(): FakeServiceWorker {
    const version = new FakeServiceWorker();
    this.installing = version;
    this.announceInstall();
    return version;
  }

  /**
   * The download succeeded: the installing version becomes the waiting one, and a
   * version that was still waiting is discarded.
   */
  finishInstall(): void {
    const version = this.installing;
    if (version === null) throw new Error('No version is installing.');
    const outdated = this.waiting;
    this.waiting = version;
    this.installing = null;
    outdated?.moveTo('redundant');
    version.moveTo('installed');
  }

  /** The download failed: the installing version is discarded. */
  failInstall(): void {
    const version = this.installing;
    if (version === null) throw new Error('No version is installing.');
    this.installing = null;
    version.moveTo('redundant');
  }

  /**
   * The waiting version takes over: the previous active one is discarded, as when no
   * page uses it any more or after a `SKIP_WAITING` message.
   */
  activateWaiting(): void {
    const version = this.waiting;
    if (version === null) throw new Error('No version is waiting.');
    const previous = this.active;
    this.active = version;
    this.waiting = null;
    previous?.moveTo('redundant');
    version.moveTo('activating');
    version.moveTo('activated');
  }

  /**
   * Shortcut for a registration that already serves the application: installs and
   * activates a first version.
   *
   * @returns The active version.
   */
  installFirstVersion(): FakeServiceWorker {
    const version = this.startInstall();
    this.finishInstall();
    this.activateWaiting();
    return version;
  }
}

/** Fake of `navigator.serviceWorker` with a single registration. */
export class FakeServiceWorkerContainer implements ServiceWorkerContainerLike {
  /** The registration every call to `register` resolves to. */
  readonly registration = new FakeServiceWorkerRegistration();

  /** Calls received by `register`, oldest first. */
  readonly registerCalls: { readonly scriptUrl: string; readonly scope: string }[] = [];

  /** Error to refuse the registrations with; `null` to accept them. */
  refusal: Error | null = null;

  /**
   * Records the call, then resolves to the registration or rejects with `refusal`.
   *
   * @param scriptUrl - URL of the service worker script.
   * @param options - `scope`: URL path to control.
   * @returns The registration.
   */
  register(
    scriptUrl: string,
    options: { readonly scope: string },
  ): Promise<FakeServiceWorkerRegistration> {
    this.registerCalls.push({ scriptUrl, scope: options.scope });
    return this.refusal === null
      ? Promise.resolve(this.registration)
      : Promise.reject(this.refusal);
  }
}
