/**
 * Synchronous copy of the saved scene, kept in `localStorage` for the moment the page is
 * hidden or left. Exposes `openExitCopyStore`, the `ExitCopyStore` it returns,
 * `browserLocalStorage` and the longest text worth offering to the store. Thin wrapper
 * only: what is stored and when is decided by `autosave.ts`, which gets the same scene
 * into IndexedDB as soon as it can and then removes the copy.
 *
 * Why a second store: a browser does not promise to finish an IndexedDB write started
 * while the page goes away, whereas a `localStorage` write is done when the call returns.
 * Every failure is silent here (storage absent, refused or full): the copy is a safety
 * net, the automatic save works without it.
 */

/** Key of the copy in `localStorage`; one per origin, like the database. */
const EXIT_COPY_KEY = 'voxel-studio:exit-copy';

/**
 * Longest text worth offering to the store, in characters: 5 MiB, what Chromium accepts
 * per origin (10 MiB at two bytes per character). A longer text cannot fit there, so the
 * caller can skip building it; a scene of about 650 000 voxels still fits. Where the
 * quota is smaller or partly used, `write` returns `false`.
 */
export const EXIT_COPY_MAX_LENGTH = 5 * 1024 * 1024;

/**
 * Gives the `localStorage` of the browser when it can be used.
 *
 * @returns The storage, or `undefined` when the browser has none or refuses access to it
 *   (site data blocked): reading the property itself throws in that case.
 */
export function browserLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Access to the exit copy. No method ever throws. */
export interface ExitCopyStore {
  /**
   * Reads the copy left by the last page that was hidden or left.
   *
   * @returns The stored text, unvalidated, or `null` when there is none or the storage
   *   cannot be read.
   */
  read(): string | null;

  /**
   * Replaces the copy. The text is stored when the call returns.
   *
   * @param text - Text to keep; at most {@link EXIT_COPY_MAX_LENGTH} characters.
   * @returns `true` when the text is stored; `false` when the storage is absent,
   *   refused or full, in which case the previous copy, if any, is left as it was.
   */
  write(text: string): boolean;

  /**
   * Removes the copy, provided it still is the one the caller knows.
   *
   * @param expected - Text the caller wrote or read. A copy holding another text was
   *   written since by another tab and is left in place.
   */
  remove(expected: string): void;
}

/**
 * Gives access to the exit copy held by a web storage.
 *
 * @param storage - Storage to use, normally the `localStorage` of the browser;
 *   `undefined` when the browser has none or refuses it. The returned store then reads
 *   nothing and stores nothing.
 * @returns The store.
 */
export function openExitCopyStore(storage: Storage | undefined): ExitCopyStore {
  return {
    read: () => {
      try {
        return storage?.getItem(EXIT_COPY_KEY) ?? null;
      } catch (error) {
        console.warn('Reading the exit copy of the scene failed.', error);
        return null;
      }
    },
    write: (text) => {
      if (storage === undefined) return false;
      try {
        storage.setItem(EXIT_COPY_KEY, text);
        return true;
      } catch (error) {
        // Usually a full storage. Not reported to the user: the scene is also being
        // written to IndexedDB, which reports its own failures.
        console.warn('Writing the exit copy of the scene failed.', error);
        return false;
      }
    },
    remove: (expected) => {
      try {
        if (storage?.getItem(EXIT_COPY_KEY) === expected) {
          storage.removeItem(EXIT_COPY_KEY);
        }
      } catch (error) {
        console.warn('Removing the exit copy of the scene failed.', error);
      }
    },
  };
}
