/**
 * Tests of the offline support as the user sees it, against a fake
 * `navigator.serviceWorker`: the messages shown when the application becomes available
 * offline and when a new version is ready, the "Recharger" action, and the silent
 * fallbacks without service worker.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';

import { ToastRegion, clearToasts } from '../../components/ui';

import {
  OFFLINE_READY_MESSAGE,
  UPDATE_ACTION_LABEL,
  UPDATE_AVAILABLE_MESSAGE,
  startOfflineSupport,
} from './offline-support';
import { FakeServiceWorkerContainer } from './test-support';

let container: FakeServiceWorkerContainer;
let reload: Mock<() => void>;

/**
 * Drives by hand the delay after which a message leaves, and nothing else: promises and
 * rendering keep the real task queue.
 */
function fakeMessageTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

/** Starts the offline support on the fake service worker, under "/voxel-studio/". */
async function start(): Promise<void> {
  await act(async () => {
    await startOfflineSupport({ basePath: '/voxel-studio/', container, reload });
  });
}

beforeEach(() => {
  container = new FakeServiceWorkerContainer();
  reload = vi.fn<() => void>();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  render(<ToastRegion />);
});

afterEach(() => {
  act(() => {
    clearToasts();
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('startOfflineSupport', () => {
  test('registers the service worker of the build under the base path', async () => {
    await start();

    expect(container.registerCalls).toEqual([
      { scriptUrl: '/voxel-studio/sw.js', scope: '/voxel-studio/' },
    ]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('waits for the page to be loaded before registering', async () => {
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const started = startOfflineSupport({ basePath: '/', container, reload });
    await Promise.resolve();
    expect(container.registerCalls).toEqual([]);

    readyState.mockReturnValue('complete');
    window.dispatchEvent(new Event('load'));
    await started;

    expect(container.registerCalls).toEqual([{ scriptUrl: '/sw.js', scope: '/' }]);
  });

  test('says once that the application works offline, then lets the message go', async () => {
    fakeMessageTimers();
    await start();
    act(() => {
      container.registration.startInstall();
      container.registration.finishInstall();
      container.registration.activateWaiting();
    });

    expect(OFFLINE_READY_MESSAGE).toBe('Voxel Studio fonctionne maintenant hors ligne.');
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE_READY_MESSAGE);
    expect(screen.queryByRole('button', { name: UPDATE_ACTION_LABEL })).toBeNull();

    // An information message: it leaves by itself.
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByRole('status')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  test('keeps the new version message on screen and changes nothing by itself', async () => {
    fakeMessageTimers();
    container.registration.installFirstVersion();
    await start();
    let next = container.registration.startInstall();
    act(() => {
      container.registration.finishInstall();
    });

    expect(UPDATE_AVAILABLE_MESSAGE).toBe('Nouvelle version disponible.');
    expect(UPDATE_ACTION_LABEL).toBe('Recharger');
    expect(screen.getByRole('status')).toHaveTextContent(UPDATE_AVAILABLE_MESSAGE);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('status')).toHaveTextContent(UPDATE_AVAILABLE_MESSAGE);
    expect(next.messages).toEqual([]);
    expect(reload).not.toHaveBeenCalled();

    // A second new version does not stack a second message.
    next = container.registration.startInstall();
    act(() => {
      container.registration.finishInstall();
    });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(next.messages).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  test('"Recharger" lets the new version take over, then reloads the page', async () => {
    container.registration.installFirstVersion();
    await start();
    const next = container.registration.startInstall();
    act(() => {
      container.registration.finishInstall();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Recharger' }));

    expect(next.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();

    act(() => {
      container.registration.activateWaiting();
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  test('closing the message leaves the running version in place', async () => {
    container.registration.installFirstVersion();
    await start();
    const next = container.registration.startInstall();
    act(() => {
      container.registration.finishInstall();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fermer le message' }));

    expect(screen.queryByRole('status')).toBeNull();
    expect(next.messages).toEqual([]);
    expect(container.registration.waiting).toBe(next);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('without service worker', () => {
  test('does nothing in a browser that has none, and shows no message', async () => {
    await act(async () => {
      await startOfflineSupport({ basePath: '/', container: undefined, reload });
    });

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(console.info).toHaveBeenCalledWith(
      'Offline mode unavailable: this browser has no service worker.',
    );
  });

  test('uses the service worker support of the browser by default: none in the test DOM', async () => {
    await expect(startOfflineSupport({ basePath: '/' })).resolves.toBeUndefined();

    expect(console.info).toHaveBeenCalledOnce();
  });

  test('goes on without message when the browser refuses the registration', async () => {
    const refusal = new Error('The operation is insecure.');
    container.refusal = refusal;

    await start();

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      'Offline mode unavailable: the browser refused the service worker.',
      refusal,
    );
    expect(reload).not.toHaveBeenCalled();
  });

  test('goes on without message when the browser forbids reading its service worker support', async () => {
    const refusal = new DOMException('The operation is insecure.', 'SecurityError');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get: () => {
        throw refusal;
      },
    });
    try {
      await expect(startOfflineSupport({ basePath: '/' })).resolves.toBeUndefined();
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }

    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      'Offline mode unavailable: the browser refused the service worker.',
      refusal,
    );
  });
});
