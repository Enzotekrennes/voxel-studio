/**
 * Storage of the automatically saved scene in IndexedDB: one database, one object
 * store, one record. Exposes `openSceneDatabase` and the `SceneDatabase` it resolves
 * to. Promise wrapper only: what is stored and when is decided by `autosave.ts`.
 */

/**
 * Name of the database in the browser. The name is constant and a browser keeps one
 * database of a given name per origin, whatever the path: every copy of the application
 * served from the same origin shares this one, for example several project sites of one
 * `account.github.io`.
 */
const DATABASE_NAME = 'voxel-studio';

/** Version of the database layout; bump it with a migration when the stores change. */
const DATABASE_VERSION = 1;

/** Object store that holds the saved scene. */
const STORE_NAME = 'autosave';

/** Key of the only record: one scene is kept, the last one edited. */
const RECORD_KEY = 'current';

/**
 * Time given to the browser to open the database, in milliseconds. Opening normally
 * takes a few milliseconds; some private browsing modes never answer, and the editor
 * must not wait for them to start.
 */
const OPEN_TIMEOUT_MS = 3000;

/** Access to the saved scene. */
export interface SceneDatabase {
  /**
   * Reads the saved record.
   *
   * @returns What was stored, unvalidated, or `undefined` when nothing was saved yet.
   * @throws Error (rejected promise) when the browser refuses the read.
   */
  read(): Promise<unknown>;

  /**
   * Replaces the saved record.
   *
   * @param record - Value to store; must be structured-cloneable.
   * @returns A promise resolved once the record is durably written.
   * @remarks The transaction is opened and committed before this method returns, so a
   *   write requested while the page is being left (`pagehide`) does not wait for an
   *   event that will never come. It remains a best effort: the browser may drop the
   *   transaction with the page before applying it, and nobody is left to see the
   *   promise settle. `autosave.ts` keeps a synchronous copy for that case.
   * @throws DOMException (rejected promise) when the write fails, `QuotaExceededError`
   *   when the storage of the browser is full.
   */
  write(record: unknown): Promise<void>;

  /** Releases the connection. The database must not be used afterwards. */
  close(): void;
}

/** Wraps an open connection. */
function wrapConnection(connection: IDBDatabase): SceneDatabase {
  return {
    read: () =>
      new Promise((resolve, reject) => {
        const request = connection
          .transaction(STORE_NAME, 'readonly')
          .objectStore(STORE_NAME)
          .get(RECORD_KEY);
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('Reading the saved scene failed.'));
        };
      }),
    write: (record) =>
      new Promise((resolve, reject) => {
        const transaction = connection.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).put(record, RECORD_KEY);
        // Commit at once instead of waiting for the success event of the request: when
        // the page is being left, that event never comes back and the browser would
        // drop the transaction with the page. Necessary, not sufficient: see `write`.
        transaction.commit();
        transaction.oncomplete = () => {
          resolve();
        };
        const fail = (): void => {
          reject(transaction.error ?? new Error('Writing the saved scene failed.'));
        };
        transaction.onerror = fail;
        transaction.onabort = fail;
      }),
    close: () => {
      connection.close();
    },
  };
}

/**
 * Opens the database of the saved scene, creating it on first use.
 *
 * @param factory - IndexedDB entry point, normally `globalThis.indexedDB`; `undefined`
 *   when the browser has none.
 * @returns The open database.
 * @throws Error (rejected promise) when IndexedDB is absent, refused (private browsing,
 *   storage disabled) or does not answer within 3 seconds. The caller then runs
 *   without automatic save.
 */
export function openSceneDatabase(
  factory: IDBFactory | undefined,
): Promise<SceneDatabase> {
  return new Promise((resolve, reject) => {
    if (factory === undefined) {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (error) {
      // Some browsers throw at once when storage is disabled.
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      reject(new Error(`IndexedDB did not answer within ${String(OPEN_TIMEOUT_MS)} ms.`));
    }, OPEN_TIMEOUT_MS);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      clearTimeout(timeout);
      // Answered after the caller gave up: nobody will use this connection.
      if (timedOut) request.result.close();
      else resolve(wrapConnection(request.result));
    };
    request.onerror = () => {
      clearTimeout(timeout);
      reject(request.error ?? new Error('Opening IndexedDB failed.'));
    };
    request.onblocked = () => {
      clearTimeout(timeout);
      reject(new Error('IndexedDB is blocked by another tab of the application.'));
    };
  });
}
