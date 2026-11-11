/**
 * Unit tests of the service worker registration against a fake `navigator.serviceWorker`:
 * the first version is announced once it is active, a later version is announced but
 * never takes over nor reloads the page by itself, and accepting it activates it then
 * reloads once.
 */
import { beforeEach, describe, expect, test, vi, type Mock } from 'vitest';

import { registerServiceWorker } from './service-worker-registration';
import { FakeServiceWorkerContainer } from './test-support';

let container: FakeServiceWorkerContainer;
let onOfflineReady: Mock<() => void>;
let onUpdateAvailable: Mock<(applyUpdate: () => void) => void>;
let reload: Mock<() => void>;

/** Registers the fake service worker as the application does. */
async function register(): Promise<void> {
  await registerServiceWorker({
    container,
    scriptUrl: '/voxel-studio/sw.js',
    scope: '/voxel-studio/',
    onOfflineReady,
    onUpdateAvailable,
    reload,
  });
}

/** Calls the `applyUpdate` function the last update announcement came with. */
function acceptUpdate(): void {
  const applyUpdate = onUpdateAvailable.mock.lastCall?.[0];
  if (applyUpdate === undefined) throw new Error('No update was announced.');
  applyUpdate();
}

beforeEach(() => {
  container = new FakeServiceWorkerContainer();
  onOfflineReady = vi.fn<() => void>();
  onUpdateAvailable = vi.fn<(applyUpdate: () => void) => void>();
  reload = vi.fn<() => void>();
});

describe('registration', () => {
  test('registers the script with the scope of the application', async () => {
    await register();

    expect(container.registerCalls).toEqual([
      { scriptUrl: '/voxel-studio/sw.js', scope: '/voxel-studio/' },
    ]);
  });

  test('rejects when the browser refuses, without announcing anything', async () => {
    container.refusal = new Error('The operation is insecure.');

    await expect(register()).rejects.toThrow('The operation is insecure.');
    expect(onOfflineReady).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  test('announces nothing when the active version is up to date', async () => {
    container.registration.installFirstVersion();

    await register();

    expect(onOfflineReady).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('first version', () => {
  test('is announced as available offline once it is active, not before', async () => {
    const { registration } = container;
    await register();

    registration.startInstall();
    registration.finishInstall();
    expect(onOfflineReady).not.toHaveBeenCalled();

    registration.activateWaiting();
    expect(onOfflineReady).toHaveBeenCalledOnce();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  test('is announced once when the browser reports a download found at registration', async () => {
    const { registration } = container;
    // The download starts with the registration; `updatefound` comes afterwards.
    registration.startInstall();
    await register();
    registration.announceInstall();

    registration.finishInstall();
    registration.activateWaiting();

    expect(onOfflineReady).toHaveBeenCalledOnce();
  });

  test('is announced when it finished downloading just before the registration', async () => {
    const { registration } = container;
    registration.startInstall();
    registration.finishInstall();
    await register();

    registration.activateWaiting();

    expect(onOfflineReady).toHaveBeenCalledOnce();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  test('is not announced when its download fails', async () => {
    const { registration } = container;
    await register();

    registration.startInstall();
    registration.failInstall();

    expect(onOfflineReady).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });
});

describe('new version', () => {
  test('is announced once downloaded, and left waiting: no takeover, no reload', async () => {
    const { registration } = container;
    const current = registration.installFirstVersion();
    await register();

    const next = registration.startInstall();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
    registration.finishInstall();

    expect(onUpdateAvailable).toHaveBeenCalledOnce();
    expect(onOfflineReady).not.toHaveBeenCalled();
    // The running version stays in charge until the user decides.
    expect(next.messages).toEqual([]);
    expect(registration.waiting).toBe(next);
    expect(registration.active).toBe(current);
    expect(current.state).toBe('activated');
    expect(reload).not.toHaveBeenCalled();
  });

  test('is announced when it was already waiting at registration', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    const next = registration.startInstall();
    registration.finishInstall();

    await register();

    expect(onUpdateAvailable).toHaveBeenCalledOnce();
    expect(next.messages).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  test('is announced when its download was in progress at registration', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    registration.startInstall();
    await register();
    registration.announceInstall();

    registration.finishInstall();

    expect(onUpdateAvailable).toHaveBeenCalledOnce();
  });

  test('is not announced when its download fails', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    await register();

    registration.startInstall();
    registration.failInstall();

    expect(onUpdateAvailable).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  test('takes over when accepted, and the page reloads once it is active', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    await register();
    const next = registration.startInstall();
    registration.finishInstall();

    acceptUpdate();

    expect(next.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    // Not yet: reloading now would bring the previous version back.
    expect(reload).not.toHaveBeenCalled();

    registration.activateWaiting();

    expect(reload).toHaveBeenCalledOnce();
    expect(onOfflineReady).not.toHaveBeenCalled();
  });

  test('reloads at once when accepted after another tab already activated it', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    await register();
    const next = registration.startInstall();
    registration.finishInstall();
    registration.activateWaiting();
    expect(reload).not.toHaveBeenCalled();

    acceptUpdate();

    expect(next.messages).toEqual([]);
    expect(reload).toHaveBeenCalledOnce();
  });

  test('reloads anyway when the accepted version is discarded for a newer one', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    await register();
    registration.startInstall();
    registration.finishInstall();

    acceptUpdate();
    // A newer download ends before the accepted version took over.
    registration.startInstall();
    registration.finishInstall();

    expect(reload).toHaveBeenCalledOnce();
  });

  test('is announced again for each later version, still without reload', async () => {
    const { registration } = container;
    registration.installFirstVersion();
    await register();

    registration.startInstall();
    registration.finishInstall();
    const latest = registration.startInstall();
    registration.finishInstall();

    expect(onUpdateAvailable).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();

    // Accepting sends the request to the version that waits now, the latest one.
    acceptUpdate();
    expect(latest.messages).toEqual([{ type: 'SKIP_WAITING' }]);
  });
});
