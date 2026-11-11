/**
 * Automatic save of the scene being edited in the browser (IndexedDB) and its
 * restoration at start. Exposes `startSceneStorage`, which does both, the delay of the
 * save and the messages shown when the storage is unavailable or its content
 * unreadable. The saved content is the text of a project file (`project-file.ts`), so a
 * restored scene goes through the same validation as an opened file.
 */
import { z } from 'zod';

import { toast } from '../../components/ui';
import { editingStore } from '../editing';

import { saveProject, projectErrorReason } from './project-actions';
import { parseProject, serializeProject } from './project-file';
import { saveStatusStore } from './save-status';
import { openSceneDatabase, type SceneDatabase } from './scene-database';

/**
 * Time without any change after which the scene is written, in milliseconds. Long
 * enough for a burst of edits (a dragged stroke, a color being picked) to end in one
 * write, short enough that closing the tab right after an edit loses nothing in
 * practice; leaving the page also writes at once.
 */
export const AUTOSAVE_DELAY_MS = 800;

/** Message shown once when the browser offers no storage (F10). */
export const AUTOSAVE_DISABLED_MESSAGE =
  'La sauvegarde automatique est désactivée : ce navigateur ne permet pas de conserver la scène (navigation privée ou stockage bloqué). Enregistrez votre scène dans un fichier avant de fermer la page.';

/** Message shown when the storage of the browser is full (design.md, messages). */
export const STORAGE_FULL_MESSAGE =
  "Enregistrement impossible : l'espace du navigateur est plein. Enregistrez la scène dans un fichier.";

/** Message shown when the automatic save fails for another reason. */
export const AUTOSAVE_FAILED_MESSAGE =
  'La sauvegarde automatique dans le navigateur a échoué. Enregistrez la scène dans un fichier pour ne rien perdre.';

/** What is stored in the browser; source of truth of {@link AutosaveRecord}. */
const autosaveRecordSchema = z.object({
  /** Text of a project file holding the scene. */
  project: z.string(),
  /** Whether the scene had changes not saved in a file when it was stored. */
  unsavedChanges: z.boolean(),
  /** When the record was written, in milliseconds since the Unix epoch. */
  savedAt: z.number(),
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
  /** Delay of the save after a change, in milliseconds; `AUTOSAVE_DELAY_MS` by default. */
  readonly delayMs?: number;
}

/** Tells the user that the saved scene could not be used and was left aside. */
function reportUnreadableSave(reason: string): void {
  toast.warning(
    `La dernière scène sauvegardée dans le navigateur est illisible (${reason}) et a été ignorée. Une scène vide est ouverte à la place.`,
    { persistent: true, unique: true },
  );
}

/**
 * Opens the automatically saved scene, unless a scene is already open or nothing usable
 * was saved.
 *
 * @param database - Storage to read.
 * @remarks On success, replaces the session of the editing store and restores the
 *   "unsaved changes" status stored with the scene. An unreadable record is reported to
 *   the user and otherwise ignored: it is overwritten by the next save.
 */
async function restoreScene(database: SceneDatabase): Promise<void> {
  if (editingStore.getState().session !== null) return;
  let stored: unknown;
  try {
    stored = await database.read();
  } catch (error) {
    console.warn('Reading the automatically saved scene failed.', error);
    reportUnreadableSave('lecture refusée par le navigateur');
    return;
  }
  if (stored === undefined) return;

  const record = autosaveRecordSchema.safeParse(stored);
  if (!record.success) {
    console.warn('The automatically saved record is malformed.', record.error);
    reportUnreadableSave('format inattendu');
    return;
  }
  const result = parseProject(record.data.project);
  if (!result.ok) {
    console.warn('The automatically saved scene is invalid.', result.error);
    reportUnreadableSave(projectErrorReason(result.error.code));
    return;
  }
  // A scene may have been opened while the storage was read: it wins.
  if (editingStore.getState().session !== null) return;
  editingStore.getState().openScene(result.scene);
  saveStatusStore.setState({ unsavedChanges: record.data.unsavedChanges });
}

/**
 * Saves the scene after each change, once the changes pause, and at once when the page
 * is hidden or left. The exit write is committed synchronously in the event handler, so
 * a reload or a closed tab right after an edit loses nothing. What can still be lost is
 * the last `delayMs` of edits when the browser gives no exit event at all: a crash, a
 * killed process, a power cut.
 *
 * @param database - Storage to write.
 * @param delayMs - Pause after the last change before writing.
 * @returns A function that stops saving and closes the storage; a save still waiting
 *   for its delay is written first.
 */
function startAutosave(database: SceneDatabase, delayMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failureReported = false;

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

  const write = (): void => {
    timer = null;
    const scene = editingStore.getState().session?.scene;
    if (scene === undefined) return;
    const record: AutosaveRecord = {
      project: serializeProject(scene),
      unsavedChanges: saveStatusStore.getState().unsavedChanges,
      savedAt: Date.now(),
    };
    database.write(record).then(() => {
      failureReported = false;
    }, reportFailure);
  };

  const flush = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    write();
  };

  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') flush();
  };

  const unsubscribe = saveStatusStore.subscribe((state, previous) => {
    if (state.changeCount === previous.changeCount) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(write, delayMs);
  });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', flush);

  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', flush);
    flush();
    database.close();
  };
}

/**
 * Starts the local storage of the scene: restores the scene saved in the browser, if
 * any and if no scene is open yet, then saves the scene being edited after each change
 * (voxels, step counters, palette, another scene opened), `AUTOSAVE_DELAY_MS` after the
 * last one, and at once when the page is hidden or left.
 *
 * @param options - See {@link SceneStorageOptions}; none needed in the application.
 * @returns A promise resolved once the restoration is over, with a function that stops
 *   the automatic save. Never rejects: without usable storage (IndexedDB absent or
 *   refused, as in strict private browsing) the application runs unsaved, a message
 *   says so once, and the returned function does nothing.
 * @remarks Reads and writes IndexedDB, may replace the session of the editing store,
 *   listens to `visibilitychange` and `pagehide`, shows messages. When no scene was
 *   restored the editing store is left without session: the editor opens its empty
 *   first scene.
 */
export async function startSceneStorage(
  options: SceneStorageOptions = {},
): Promise<() => void> {
  // "in": an explicit `undefined` means "no IndexedDB", not "use the default".
  const factory =
    'indexedDb' in options
      ? options.indexedDb
      : typeof indexedDB === 'undefined'
        ? undefined
        : indexedDB;
  let database: SceneDatabase;
  try {
    database = await openSceneDatabase(factory);
  } catch (error) {
    console.warn('Automatic save disabled: the browser storage is unavailable.', error);
    toast.warning(AUTOSAVE_DISABLED_MESSAGE, { persistent: true, unique: true });
    return () => undefined;
  }
  await restoreScene(database);
  return startAutosave(database, options.delayMs ?? AUTOSAVE_DELAY_MS);
}
