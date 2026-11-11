/**
 * Unit tests of the exit copy store: the copy is stored when `write` returns, read back
 * and removed only by who knows its text, and nothing ever throws when the storage of
 * the browser is absent, refused or full.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { browserLocalStorage, openExitCopyStore } from './exit-copy';

/** A storage that refuses every access, as a browser that blocks site data does. */
function refuseEveryAccess(): void {
  const refuse = (): never => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('with a storage', () => {
  test('reads nothing before anything was written', () => {
    expect(openExitCopyStore(localStorage).read()).toBeNull();
  });

  test('stores the text at once, for any store opened on the same storage', () => {
    const store = openExitCopyStore(localStorage);

    expect(store.write('first')).toBe(true);
    expect(store.write('second')).toBe(true);

    expect(store.read()).toBe('second');
    // What a page loaded later reads.
    expect(openExitCopyStore(localStorage).read()).toBe('second');
  });

  test('removes the copy it is given the text of', () => {
    const store = openExitCopyStore(localStorage);
    store.write('mine');

    store.remove('mine');

    expect(store.read()).toBeNull();
  });

  test('leaves in place a copy that someone else wrote since', () => {
    const store = openExitCopyStore(localStorage);
    store.write('mine');
    openExitCopyStore(localStorage).write('written by another tab');

    store.remove('mine');

    expect(store.read()).toBe('written by another tab');
  });

  test('shares the storage with other keys without touching them', () => {
    localStorage.setItem('other-application', 'kept');
    const store = openExitCopyStore(localStorage);
    store.write('mine');

    store.remove('mine');

    expect(localStorage.getItem('other-application')).toBe('kept');
    expect(localStorage).toHaveLength(1);
  });
});

describe('when the storage cannot be used', () => {
  test('reads nothing and stores nothing without a storage', () => {
    const store = openExitCopyStore(undefined);

    expect(store.write('text')).toBe(false);
    expect(store.read()).toBeNull();
    expect(() => {
      store.remove('text');
    }).not.toThrow();
  });

  test('says that a full storage did not take the text, and keeps the previous copy', () => {
    const store = openExitCopyStore(localStorage);
    store.write('previous');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded.', 'QuotaExceededError');
    });

    expect(store.write('too long')).toBe(false);

    expect(store.read()).toBe('previous');
  });

  test('never throws when the storage refuses every access', () => {
    const store = openExitCopyStore(localStorage);
    refuseEveryAccess();

    expect(store.read()).toBeNull();
    expect(store.write('text')).toBe(false);
    expect(() => {
      store.remove('text');
    }).not.toThrow();
  });
});

describe('browserLocalStorage', () => {
  test('gives the storage of the browser', () => {
    expect(browserLocalStorage()).toBe(localStorage);
  });

  test('gives nothing when the browser refuses access to its storage', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (original === undefined) throw new Error('No localStorage in this environment.');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    try {
      expect(browserLocalStorage()).toBeUndefined();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});
