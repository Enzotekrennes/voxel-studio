/**
 * Unit tests of the automatic save and of its restoration, against an in-memory
 * IndexedDB: the scene comes back after a "new visit", the save waits for a pause and
 * runs at once when the page is hidden, an unreadable save is ignored with a message,
 * and the application runs without storage.
 */
import { IDBFactory, IDBObjectStore, IDBTransaction } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../components/ui';
import { editingStore } from '../editing';
import { createCommand, createScene, type Scene } from '../scene';
import { stepsStore } from '../steps';

import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_DISABLED_MESSAGE,
  STORAGE_FULL_MESSAGE,
  startSceneStorage,
  type AutosaveRecord,
} from './autosave';
import { parseProject, serializeProject } from './project-file';
import { markSavedToFile, notifyPaletteEdited, saveStatusStore } from './save-status';
import { openSceneDatabase } from './scene-database';

let factory: IDBFactory;
let stopStorage: (() => void) | null = null;

/** Starts the storage on the test database, as the application does at launch. */
async function start(): Promise<void> {
  stopStorage = await startSceneStorage({ indexedDb: factory });
}

/**
 * Reads what the browser holds. Transactions on a database run in the order they were
 * created, so a write requested before this call is finished when it resolves.
 */
async function storedRecord(): Promise<unknown> {
  const database = await openSceneDatabase(factory);
  try {
    return await database.read();
  } finally {
    database.close();
  }
}

/** Puts a record in the browser, as a previous visit would have. */
async function storeRecord(record: unknown): Promise<void> {
  const database = await openSceneDatabase(factory);
  await database.write(record);
  database.close();
}

/** Scene saved in the browser, read back through the project format. */
async function storedScene(): Promise<Scene> {
  const record = (await storedRecord()) as AutosaveRecord;
  const result = parseProject(record.project);
  if (!result.ok) throw new Error(`Stored scene refused: ${result.error.detail}`);
  return result.scene;
}

/** Scene currently open in the editing store, or `null`. */
function openScene(): Scene | null {
  return editingStore.getState().session?.scene ?? null;
}

/** Lays one voxel on the ground of the open scene, at its current step. */
function layVoxel(x: number): void {
  const scene = openScene();
  if (scene === null) throw new Error('No scene is open.');
  editingStore
    .getState()
    .execute(
      createCommand(scene.grid, [{ x, y: 0, z: 0, color: 3, step: scene.currentStep }]),
    );
}

beforeEach(() => {
  factory = new IDBFactory();
  editingStore.getState().closeScene();
  // Only the delay of the save is driven by hand: the in-memory database needs the real
  // task queue of the runtime.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(toast, 'warning');
  vi.spyOn(toast, 'error');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  stopStorage?.();
  stopStorage = null;
  clearToasts();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('saving', () => {
  test('writes the scene once the changes pause, not before', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }, 'Maison'));
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(await storedRecord()).toBeUndefined();

    vi.advanceTimersByTime(1);

    const saved = await storedScene();
    expect(saved.name).toBe('Maison');
    expect(saved.grid.voxelCount).toBe(2);
    expect(((await storedRecord()) as AutosaveRecord).unsavedChanges).toBe(true);
  });

  test('writes after a new step, a palette edit and a save to a file', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    stepsStore.getState().nextStep();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect((await storedScene()).stepCount).toBe(2);

    openScene()?.palette.setColor(3, { r: 1, g: 2, b: 3, a: 255 });
    notifyPaletteEdited();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect((await storedScene()).palette.getColor(3)).toEqual({
      r: 1,
      g: 2,
      b: 3,
      a: 255,
    });

    markSavedToFile();
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect(((await storedRecord()) as AutosaveRecord).unsavedChanges).toBe(false);
  });

  test('writes at once when the page is left or hidden', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);

    window.dispatchEvent(new Event('pagehide'));
    expect((await storedScene()).grid.voxelCount).toBe(1);

    layVoxel(1);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect((await storedScene()).grid.voxelCount).toBe(2);
  });

  test('commits the write before the page-exit handler returns', async () => {
    // Regression: without an explicit commit the transaction waited for an event that
    // never reaches a page being unloaded, and an edit followed by a reload was lost.
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit');

    window.dispatchEvent(new Event('pagehide'));

    expect(put).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect((await storedScene()).grid.voxelCount).toBe(1);
  });

  test('does not write when nothing changed since the last save', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const first = (await storedRecord()) as AutosaveRecord;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    window.dispatchEvent(new Event('pagehide'));
    editingStore.getState().setActiveColor(7);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    expect(put).not.toHaveBeenCalled();
    expect(await storedRecord()).toEqual(first);
  });

  test('stops writing once stopped, after a last pending save', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);

    stopStorage?.();
    stopStorage = null;
    expect((await storedScene()).grid.voxelCount).toBe(1);

    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect((await storedScene()).grid.voxelCount).toBe(1);
  });

  test('says once that the browser storage is full, and offers to save a file', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Quota exceeded.', 'QuotaExceededError');
    });

    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await storedRecord();

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      STORAGE_FULL_MESSAGE,
      expect.objectContaining({
        action: expect.objectContaining({
          label: 'Enregistrer dans un fichier',
        }) as unknown,
      }),
    );
    // The editor keeps working on the scene in memory.
    expect(openScene()?.grid.voxelCount).toBe(2);
  });
});

describe('restoring at start', () => {
  test('opens the scene of the previous visit: voxels, steps, palette, name', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 16, y: 8, z: 4 }, 'Phare'));
    layVoxel(0);
    stepsStore.getState().nextStep();
    layVoxel(1);
    openScene()?.palette.setColor(3, { r: 10, g: 20, b: 30, a: 255 });
    notifyPaletteEdited();
    window.dispatchEvent(new Event('pagehide'));
    await storedRecord();
    stopStorage?.();
    editingStore.getState().closeScene();

    await start();

    const restored = openScene();
    expect(restored?.name).toBe('Phare');
    expect(restored?.grid.size).toEqual({ x: 16, y: 8, z: 4 });
    expect(restored?.grid.getVoxel(0, 0, 0)).toEqual({ color: 3, step: 1 });
    expect(restored?.grid.getVoxel(1, 0, 0)).toEqual({ color: 3, step: 2 });
    expect(restored?.palette.getColor(3)).toEqual({ r: 10, g: 20, b: 30, a: 255 });
    expect(stepsStore.getState()).toMatchObject({ currentStep: 2, stepCount: 2 });
    expect(saveStatusStore.getState().unsavedChanges).toBe(true);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  test('restores on the last step a scene stored with an earlier current step', async () => {
    const document = JSON.parse(
      serializeProject(createScene({ x: 4, y: 4, z: 4 })),
    ) as Record<string, unknown>;
    await storeRecord({
      project: JSON.stringify({ ...document, currentStep: 1, stepCount: 3 }),
      unsavedChanges: false,
      savedAt: 0,
    });

    await start();

    expect(openScene()).toMatchObject({ currentStep: 3, stepCount: 3 });
    expect(stepsStore.getState()).toMatchObject({ currentStep: 3, stepCount: 3 });
  });

  test('restores a scene that was saved to a file as having no unsaved change', async () => {
    const scene = createScene({ x: 4, y: 4, z: 4 });
    scene.grid.setVoxel(0, 0, 0, 1, 1);
    await storeRecord({
      project: serializeProject(scene),
      unsavedChanges: false,
      savedAt: 0,
    });

    await start();

    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(saveStatusStore.getState().unsavedChanges).toBe(false);
  });

  test('opens nothing on a first visit, and says nothing', async () => {
    await start();

    expect(openScene()).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  test('keeps a scene that is already open', async () => {
    const saved = createScene({ x: 4, y: 4, z: 4 });
    await storeRecord({
      project: serializeProject(saved),
      unsavedChanges: false,
      savedAt: 0,
    });
    const current = createScene({ x: 8, y: 8, z: 8 });
    editingStore.getState().openScene(current);

    await start();

    expect(openScene()).toBe(current);
  });

  test.each<[string, unknown, string]>([
    ['a record of another shape', 42, 'format inattendu'],
    [
      'a scene that is not a project',
      { project: 'not json', unsavedChanges: false, savedAt: 0 },
      "son contenu n'est pas celui d'un fichier Voxel Studio",
    ],
    [
      'a scene of an unknown version',
      { project: '{"version":99}', unsavedChanges: false, savedAt: 0 },
      'version de format inconnue',
    ],
  ])('ignores %s with a message, then saves again', async (_case, record, reason) => {
    await storeRecord(record);

    await start();

    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    const message = vi.mocked(toast.warning).mock.calls[0]?.[0] ?? '';
    expect(message).toContain(
      'La dernière scène sauvegardée dans le navigateur est illisible',
    );
    expect(message).toContain(reason);

    // The editor then opens its empty first scene, which replaces the bad record.
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect((await storedScene()).grid.size).toEqual({ x: 32, y: 32, z: 32 });
  });
});

describe('without storage', () => {
  /** Runs an editing session and checks that it works unsaved, with one warning. */
  async function expectEditorWorksUnsaved(): Promise<void> {
    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(AUTOSAVE_DISABLED_MESSAGE, {
      persistent: true,
      unique: true,
    });

    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    window.dispatchEvent(new Event('pagehide'));

    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(saveStatusStore.getState().unsavedChanges).toBe(true);
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(await storedRecord()).toBeUndefined();
  }

  test('runs when the browser has no IndexedDB, and says so once', async () => {
    stopStorage = await startSceneStorage({ indexedDb: undefined });

    await expectEditorWorksUnsaved();
  });

  test('runs when the browser refuses to open the database', async () => {
    const refusing = new IDBFactory();
    vi.spyOn(refusing, 'open').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    stopStorage = await startSceneStorage({ indexedDb: refusing });

    await expectEditorWorksUnsaved();
  });

  test('runs when opening the database fails later', async () => {
    const failing = new IDBFactory();
    vi.spyOn(failing, 'open').mockImplementation(() => {
      const request = { error: new DOMException('Refused.', 'InvalidStateError') };
      queueMicrotask(() => {
        (request as unknown as IDBOpenDBRequest).onerror?.(new Event('error'));
      });
      // Only the members read by the code under test exist on this stand-in request.
      return request as unknown as IDBOpenDBRequest;
    });
    stopStorage = await startSceneStorage({ indexedDb: failing });

    await expectEditorWorksUnsaved();
  });

  test('runs when the database never answers', async () => {
    const silent = new IDBFactory();
    // A request on which no event ever fires.
    vi.spyOn(silent, 'open').mockReturnValue({} as unknown as IDBOpenDBRequest);
    const starting = startSceneStorage({ indexedDb: silent });
    vi.advanceTimersByTime(3000);
    stopStorage = await starting;

    await expectEditorWorksUnsaved();
  });
});
