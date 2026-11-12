/**
 * Automatic save of the scene being edited in the browser and its restoration at start.
 * Exposes `startSceneStorage`, which does both, the delays of the save and the messages
 * shown when the storage is unavailable or its content unreadable. The saved content is
 * the text of a project file (`project-file.ts`), so a restored scene goes through the
 * same validation as an opened file, weight included (`scene-weight.ts`). Opening the
 * application with `?reset` in its address skips the restoration (`reset-request.ts`).
 *
 * The scene is saved in IndexedDB (`scene-database.ts`). A browser may drop an IndexedDB
 * write started while the page goes away, so whatever IndexedDB has not confirmed when
 * the page is hidden or left is also copied, synchronously, to `localStorage`
 * (`exit-copy.ts`). The next start restores the newer of the two, brings IndexedDB up to
 * date and removes the copy.
 */
import { z } from 'zod';

import { toast } from '../../components/ui';
import { editingStore } from '../editing';

import {
  EXIT_COPY_MAX_LENGTH,
  browserLocalStorage,
  openExitCopyStore,
  type ExitCopyStore,
} from './exit-copy';
import { saveProject, projectErrorReason } from './project-actions';
import { parseProject, serializeProject } from './project-file';
import { clearResetRequest, isResetRequested } from './reset-request';
import { saveStatusStore } from './save-status';
import { openSceneDatabase, type SceneDatabase } from './scene-database';
import { TOO_HEAVY_REASON, isTooHeavyToOpen } from './scene-weight';

/**
 * Time without any change after which the scene is written, in milliseconds. Long
 * enough for a burst of edits (a dragged stroke, a color being picked) to end in one
 * write of a scene that takes a while to serialize. Small scenes do not wait that long:
 * see `SMALL_SCENE_AUTOSAVE_DELAY_MS`.
 */
export const AUTOSAVE_DELAY_MS = 800;

/**
 * Largest scene, in voxels, written almost at once instead of after `AUTOSAVE_DELAY_MS`.
 * Serializing a scene keeps the page busy for 0.3 to 0.5 ms per thousand voxels (65 to
 * 95 ms at 200 000 voxels): at 10 000 voxels a write costs about 5 ms, a fraction of a
 * frame, and can follow each gesture.
 */
export const SMALL_SCENE_MAX_VOXELS = 10_000;

/**
 * Time without any change after which a small scene is written, in milliseconds. Short,
 * so that the scene is in IndexedDB almost as soon as a gesture ends, while the page is
 * still there to see the write through; not zero, so that the many changes per second of
 * a color being picked still end in one write.
 */
export const SMALL_SCENE_AUTOSAVE_DELAY_MS = 100;

/** Message shown once when the browser offers no storage (F10). */
export const AUTOSAVE_DISABLED_MESSAGE =
  'La sauvegarde automatique est désactivée : ce navigateur ne permet pas de conserver la scène (navigation privée ou stockage bloqué). Enregistrez votre scène dans un fichier avant de fermer la page.';

/** Message shown when the storage of the browser is full (design.md, messages). */
export const STORAGE_FULL_MESSAGE =
  "Enregistrement impossible : l'espace du navigateur est plein. Enregistrez la scène dans un fichier.";

/** Message shown when the automatic save fails for another reason. */
export const AUTOSAVE_FAILED_MESSAGE =
  'La sauvegarde automatique dans le navigateur a échoué. Enregistrez la scène dans un fichier pour ne rien perdre.';

/** Message shown when the saved scene is too heavy to be displayed and was left aside. */
export const SAVE_TOO_HEAVY_MESSAGE = `La dernière scène sauvegardée dans le navigateur est trop lourde à afficher (${TOO_HEAVY_REASON}) et n'a pas été ouverte. Une scène vide est ouverte à la place ; la sauvegarde sera remplacée dès que vous modifierez cette scène.`;

/**
 * Latest `savedAt` a record may carry: the largest integer that numbers still tell from
 * its neighbors. A record is dated after the one it follows, so its date must stay a
 * number that can be compared and incremented; the clock of a machine is about 285 000
 * years away from this bound, which only a record written by hand can approach.
 */
const MAX_SAVED_AT = Number.MAX_SAFE_INTEGER;

/**
 * What is stored in the browser; source of truth of {@link AutosaveRecord}. Whatever is
 * read back from IndexedDB or from the exit copy is checked against it before use.
 */
export const autosaveRecordSchema = z.object({
  /** Text of a project file holding the scene. */
  project: z.string(),
  /** Whether the scene had changes not saved in a file when it was stored. */
  unsavedChanges: z.boolean(),
  /**
   * When the record was made, in whole milliseconds since the Unix epoch, from 0 to
   * `MAX_SAVED_AT`, and later than the record it follows. Tells which of two records is
   * the newer one.
   */
  savedAt: z.int().min(0).max(MAX_SAVED_AT),
});

/** Record of the automatically saved scene. */
export type AutosaveRecord = z.infer<typeof autosaveRecordSchema>;

/** Options of {@link startSceneStorage}. */
export interface SceneStorageOptions {
  /**
   * IndexedDB entry point to use; the one of the browser by default. Pass `undefined`
   * explicitly to run as a browser without IndexedDB.
   */
  readonly indexedDb?: IDBFactory | undefined;
  /**
   * Storage of the copy made when the page is hidden or left; the `localStorage` of the
   * browser by default. Pass `undefined` explicitly to run as a browser without it.
   */
  readonly exitStorage?: Storage | undefined;
  /**
   * Delay of the save after a change, in milliseconds; `AUTOSAVE_DELAY_MS` by default.
   * Scenes of `SMALL_SCENE_MAX_VOXELS` voxels or less never wait longer than
   * `SMALL_SCENE_AUTOSAVE_DELAY_MS`.
   */
  readonly delayMs?: number;
}

/** An exit copy as it sits in its store. */
interface ExitCopy {
  /** Stored text: the JSON of a record. */
  readonly text: string;
  /** `savedAt` of that record. */
  readonly savedAt: number;
}

/** What the restoration leaves to the automatic save that follows it. */
interface RestoreOutcome {
  /**
   * `savedAt` of the restored record, or of the record left aside because its scene is
   * too heavy; 0 otherwise. The records made afterwards are dated later.
   */
  readonly savedAt: number;
  /**
   * Set when the scene was restored from the exit copy: the restored record, which
   * IndexedDB does not hold yet, and the copy it was read from.
   */
  readonly pending: { readonly record: AutosaveRecord; readonly copy: ExitCopy } | null;
  /**
   * Whether a saved scene was left aside though it may be worth keeping: IndexedDB
   * refused to give the record, or the scene is too heavy to be displayed. The empty
   * scene opened instead must not replace it.
   */
  readonly saveSetAside: boolean;
}

/** Outcome of a restoration that restored nothing and has nothing to protect. */
const NOTHING_RESTORED: RestoreOutcome = {
  savedAt: 0,
  pending: null,
  saveSetAside: false,
};

/** Tells the user that the saved scene could not be used and was left aside. */
function reportUnreadableSave(reason: string): void {
  toast.warning(
    `La dernière scène sauvegardée dans le navigateur est illisible (${reason}) et a été ignorée. Une scène vide est ouverte à la place.`,
    { persistent: true, unique: true },
  );
}

/**
 * Reads the record held by the text of an exit copy.
 *
 * @param text - Text read from the exit copy store.
 * @returns The record, or `null` when the text is not the JSON of a record.
 */
function parseExitCopy(text: string): AutosaveRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Not JSON: something else wrote under the key, or the text was cut.
    return null;
  }
  const record = autosaveRecordSchema.safeParse(value);
  return record.success ? record.data : null;
}

/**
 * Opens the automatically saved scene, unless a scene is already open or nothing usable
 * was saved. The record of IndexedDB and the exit copy are both read, and the newer one
 * whose scene is valid is opened: never a state older than the last one saved.
 *
 * @param database - Storage to read.
 * @param exitCopies - Store of the copy made when the page was last hidden or left.
 * @returns What the automatic save needs to carry on; see {@link RestoreOutcome}.
 * @remarks On success, replaces the session of the editing store and restores the
 *   "unsaved changes" status stored with the scene. An unreadable record of IndexedDB is
 *   reported to the user when no scene could be opened, and otherwise ignored: it is
 *   overwritten by the next save. An exit copy that is unreadable, or not newer than the
 *   record of IndexedDB, is removed without a word. A valid scene too heavy to be
 *   displayed (`isTooHeavyToOpen`) is not opened, and no older one in its place: a
 *   message says so, no scene is open and both stores are left as they are.
 */
async function restoreScene(
  database: SceneDatabase,
  exitCopies: ExitCopyStore,
): Promise<RestoreOutcome> {
  if (editingStore.getState().session !== null) return NOTHING_RESTORED;

  const copyText = exitCopies.read();
  const copyRecord = copyText === null ? null : parseExitCopy(copyText);
  if (copyText !== null && copyRecord === null) {
    console.warn('The exit copy of the scene is malformed and was removed.');
    exitCopies.remove(copyText);
  }

  let stored: unknown;
  let unreadableReason: string | null = null;
  let saveSetAside = false;
  try {
    stored = await database.read();
  } catch (error) {
    console.warn('Reading the automatically saved scene failed.', error);
    unreadableReason = 'lecture refusée par le navigateur';
    saveSetAside = true;
  }
  // A scene may have been opened while the storage was read: it wins.
  if (editingStore.getState().session !== null) return NOTHING_RESTORED;

  // Newest first; at the same age the record of IndexedDB, which needs no further write.
  const candidates: { record: AutosaveRecord; copy: ExitCopy | null }[] = [];
  if (stored !== undefined) {
    const record = autosaveRecordSchema.safeParse(stored);
    if (record.success) {
      candidates.push({ record: record.data, copy: null });
    } else {
      console.warn('The automatically saved record is malformed.', record.error);
      unreadableReason = 'format inattendu';
    }
  }
  if (copyText !== null && copyRecord !== null) {
    candidates.push({
      record: copyRecord,
      copy: { text: copyText, savedAt: copyRecord.savedAt },
    });
  }
  candidates.sort((a, b) => b.record.savedAt - a.record.savedAt);

  for (const { record, copy } of candidates) {
    const result = parseProject(record.project);
    if (!result.ok) {
      console.warn('An automatically saved scene is invalid.', result.error);
      if (copy === null) unreadableReason = projectErrorReason(result.error.code);
      else exitCopies.remove(copy.text);
      continue;
    }
    if (isTooHeavyToOpen(result.scene.grid)) {
      // Meshing it would freeze or crash the tab, at this start and at every later one.
      console.warn('The automatically saved scene is too heavy to be displayed.');
      toast.warning(SAVE_TOO_HEAVY_MESSAGE, { persistent: true, unique: true });
      return { savedAt: record.savedAt, pending: null, saveSetAside: true };
    }
    editingStore.getState().openScene(result.scene);
    saveStatusStore.setState({ unsavedChanges: record.unsavedChanges });
    // IndexedDB holds this scene: a copy still there is the same save or an older one.
    if (copy === null && copyText !== null) exitCopies.remove(copyText);
    return {
      savedAt: record.savedAt,
      pending: copy === null ? null : { record, copy },
      saveSetAside: false,
    };
  }

  if (unreadableReason !== null) reportUnreadableSave(unreadableReason);
  return { ...NOTHING_RESTORED, saveSetAside };
}

/**
 * Starts without the saved scene, on a reset request: nothing is restored, so the editor
 * opens its empty first scene, which the automatic save then writes over the saved one
 * like any new scene.
 *
 * @param exitCopies - Store of the copy made when the page was last hidden or left.
 * @returns The outcome of a restoration that restored nothing.
 * @remarks The record of IndexedDB is not read. The exit copy is removed without being
 *   examined: left in place, a later start could restore it over the new scene.
 */
function skipRestoration(exitCopies: ExitCopyStore): RestoreOutcome {
  const copyText = exitCopies.read();
  if (copyText !== null) exitCopies.remove(copyText);
  return NOTHING_RESTORED;
}

/**
 * Saves the scene in IndexedDB after each change, once the changes pause (see
 * `AUTOSAVE_DELAY_MS` and `SMALL_SCENE_AUTOSAVE_DELAY_MS`), and at once when the page is
 * hidden or left.
 *
 * A write started while the page goes away is not sure to reach IndexedDB: the browser
 * may abort it with the page. Chromium does when the commit still waits for its disk
 * quota check, which it asks again once nothing was committed for 30 seconds: the first
 * write of a visit, or an edit made after a pause, was lost in a quarter to a half of
 * the reloads measured. So when the page is hidden or left, the last record IndexedDB
 * has not confirmed is also written to the exit copy store, synchronously, and removed
 * from it once IndexedDB confirms that record or a later one.
 *
 * What can still be lost are the changes made during the delay of the save, in two
 * cases: the browser gives no exit event at all (a crash, a killed process, a power
 * cut), or the scene does not fit in the exit copy store and the browser aborts the
 * exit write.
 *
 * @param database - Storage to write.
 * @param exitCopies - Store of the copy made when the page is hidden or left.
 * @param delayMs - Pause after the last change before writing a scene that is not small.
 * @param restored - Outcome of the restoration that preceded. A scene restored from the
 *   exit copy is written to IndexedDB at once; while a saved scene is set aside (record
 *   that could not be read, scene too heavy), an empty scene without any change is not
 *   written over it.
 * @returns A function that stops saving and closes the storage; a save still waiting
 *   for its delay is written first.
 */
function startAutosave(
  database: SceneDatabase,
  exitCopies: ExitCopyStore,
  delayMs: number,
  restored: RestoreOutcome,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failureReported = false;
  // `savedAt` of the newest record made or restored here: the next one is later.
  let lastSavedAt = restored.savedAt;
  // `savedAt` of the newest record IndexedDB confirmed, as far as this page knows.
  let confirmedSavedAt = restored.pending === null ? restored.savedAt : 0;
  // Newest record handed to IndexedDB and not confirmed yet.
  let unconfirmed: AutosaveRecord | null = null;
  // Exit copy this page answers for: written here, or found at start and restored.
  let exitCopy: ExitCopy | null = restored.pending?.copy ?? null;
  let keepSaveSetAside = restored.saveSetAside;

  const reportFailure = (error: unknown): void => {
    console.error('The automatic save failed.', error);
    if (failureReported) return;
    failureReported = true;
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    toast.error(full ? STORAGE_FULL_MESSAGE : AUTOSAVE_FAILED_MESSAGE, {
      unique: true,
      action: {
        label: 'Enregistrer dans un fichier',
        onSelect: () => {
          const scene = editingStore.getState().session?.scene;
          if (scene !== undefined) void saveProject({ scene, engine: null });
        },
      },
    });
  };

  const send = (record: AutosaveRecord): void => {
    unconfirmed = record;
    database.write(record).then(() => {
      failureReported = false;
      confirmedSavedAt = Math.max(confirmedSavedAt, record.savedAt);
      if (unconfirmed === record) unconfirmed = null;
      // The exit copy is only needed while IndexedDB is behind it.
      if (exitCopy !== null && exitCopy.savedAt <= confirmedSavedAt) {
        exitCopies.remove(exitCopy.text);
        exitCopy = null;
      }
    }, reportFailure);
  };

  const save = (): void => {
    timer = null;
    const scene = editingStore.getState().session?.scene;
    if (scene === undefined) return;
    const { unsavedChanges } = saveStatusStore.getState();
    if (keepSaveSetAside) {
      // The scene the editor opened because the saved one could not be read or
      // displayed: writing it would replace a save that may be valid with nothing.
      if (scene.grid.voxelCount === 0 && !unsavedChanges) return;
      keepSaveSetAside = false;
    }
    // Later than the previous record even if the clock of the machine went back, short
    // of the bound: a date past it would make the record unreadable at the next start.
    lastSavedAt = Math.min(Math.max(Date.now(), lastSavedAt + 1), MAX_SAVED_AT);
    send({ project: serializeProject(scene), unsavedChanges, savedAt: lastSavedAt });
  };

  const flush = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    save();
  };

  const saveOnExit = (): void => {
    flush();
    if (unconfirmed === null || exitCopy?.savedAt === unconfirmed.savedAt) return;
    // Too long for any store: do not spend the last moments of the page building it.
    if (unconfirmed.project.length > EXIT_COPY_MAX_LENGTH) return;
    const text = JSON.stringify(unconfirmed);
    if (exitCopies.write(text)) exitCopy = { text, savedAt: unconfirmed.savedAt };
  };

  const saveDelay = (): number => {
    const voxelCount = editingStore.getState().session?.scene.grid.voxelCount ?? 0;
    return voxelCount <= SMALL_SCENE_MAX_VOXELS
      ? Math.min(delayMs, SMALL_SCENE_AUTOSAVE_DELAY_MS)
      : delayMs;
  };

  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') saveOnExit();
  };

  const unsubscribe = saveStatusStore.subscribe((state, previous) => {
    if (state.changeCount === previous.changeCount) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(save, saveDelay());
  });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', saveOnExit);

  // Restored from the exit copy: IndexedDB missed that save, give it now.
  if (restored.pending !== null) send(restored.pending.record);

  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', saveOnExit);
    flush();
    database.close();
  };
}

/**
 * Starts the local storage of the scene: restores the scene saved in the browser, if
 * any, if no scene is open yet and unless the address of the page asks for a reset (see
 * `reset-request.ts`), then saves the scene being edited after each change
 * (voxels, step counters, palette, another scene opened) once the changes pause
 * (`SMALL_SCENE_AUTOSAVE_DELAY_MS` for a small scene, `AUTOSAVE_DELAY_MS` otherwise),
 * and at once when the page is hidden or left.
 *
 * @param options - See {@link SceneStorageOptions}; none needed in the application.
 * @returns A promise resolved once the restoration is over, with a function that stops
 *   the automatic save. Never rejects: without usable storage (IndexedDB absent or
 *   refused, as in strict private browsing, be it by an exception thrown when
 *   `indexedDB` is merely read) the application runs unsaved, a message says so once,
 *   and the returned function does nothing.
 * @remarks Reads and writes IndexedDB and, when the page is hidden or left, the exit
 *   copy in `localStorage` (not used at all without IndexedDB; silently skipped when it
 *   is absent, refused or full). May replace the session of the editing store, listens
 *   to `visibilitychange` and `pagehide`, shows messages. Nothing is written before the
 *   restoration is over. When no scene was restored the editing store is left without
 *   session: the editor opens its empty first scene. A saved scene too heavy to be
 *   displayed is not restored and stays saved until the user changes the scene opened
 *   instead. On a reset request the saved scene is not read, the exit copy is removed
 *   and the reset parameter is taken out of the address.
 */
export async function startSceneStorage(
  options: SceneStorageOptions = {},
): Promise<() => void> {
  // Read before anything is awaited: when the application starts the storage twice in a
  // row (React strict mode), both calls must see a request that the first one removes.
  const resetRequested = isResetRequested();
  let database: SceneDatabase;
  try {
    // Read here, where a failure is caught: a browser that denies storage may throw a
    // `SecurityError` as soon as `indexedDB` is read, before anything is opened.
    // "in": an explicit `undefined` means "no IndexedDB", not "use the default".
    const factory =
      'indexedDb' in options
        ? options.indexedDb
        : typeof indexedDB === 'undefined'
          ? undefined
          : indexedDB;
    database = await openSceneDatabase(factory);
  } catch (error) {
    console.warn('Automatic save disabled: the browser storage is unavailable.', error);
    toast.warning(AUTOSAVE_DISABLED_MESSAGE, { persistent: true, unique: true });
    // Nothing is saved here, so there is nothing to skip: the request is honored.
    if (resetRequested) clearResetRequest();
    return () => undefined;
  }
  const exitCopies = openExitCopyStore(
    'exitStorage' in options ? options.exitStorage : browserLocalStorage(),
  );
  const restored = resetRequested
    ? skipRestoration(exitCopies)
    : await restoreScene(database, exitCopies);
  if (resetRequested) clearResetRequest();
  return startAutosave(
    database,
    exitCopies,
    options.delayMs ?? AUTOSAVE_DELAY_MS,
    restored,
  );
}
