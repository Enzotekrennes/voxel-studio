/**
 * Unit tests of the automatic save and of its restoration, against an in-memory
 * IndexedDB and the `localStorage` of the test environment: the scene comes back after
 * a "new visit", the save waits for a pause (a short one for a small scene) and runs at
 * once when the page is hidden or left, a change made right before leaving survives a
 * browser that drops the exit write, the newer of the two stores is restored, an
 * unreadable save is ignored with a message, a saved scene too heavy to be displayed is
 * neither opened nor erased, `?reset` in the address starts without the saved scene, and
 * the application runs without storage.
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
  SAVE_TOO_HEAVY_MESSAGE,
  SMALL_SCENE_AUTOSAVE_DELAY_MS,
  SMALL_SCENE_MAX_VOXELS,
  STORAGE_FULL_MESSAGE,
  startSceneStorage,
  type AutosaveRecord,
} from './autosave';
import { EXIT_COPY_MAX_LENGTH, openExitCopyStore } from './exit-copy';
import { parseProject, serializeProject } from './project-file';
import { markSavedToFile, notifyPaletteEdited, saveStatusStore } from './save-status';
import { openSceneDatabase } from './scene-database';
import { HEAVY_CHECKERBOARD_SIZE, createCheckerboardScene } from './test-support';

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

/** Scene held by a record, read back through the project format. */
function sceneOf(record: AutosaveRecord): Scene {
  const result = parseProject(record.project);
  if (!result.ok) throw new Error(`Stored scene refused: ${result.error.detail}`);
  return result.scene;
}

/** Scene saved in the browser, read back through the project format. */
async function storedScene(): Promise<Scene> {
  return sceneOf((await storedRecord()) as AutosaveRecord);
}

/** Text of the exit copy as the next page would read it, or `null` when there is none. */
function exitCopyText(): string | null {
  return openExitCopyStore(localStorage).read();
}

/** Record held by the exit copy; fails the test when there is no copy. */
function exitCopyRecord(): AutosaveRecord {
  const text = exitCopyText();
  if (text === null) throw new Error('No exit copy was written.');
  return JSON.parse(text) as AutosaveRecord;
}

/** Leaves an exit copy in the browser, as a page hidden or left earlier would have. */
function leaveExitCopy(record: unknown): string {
  const text = typeof record === 'string' ? record : JSON.stringify(record);
  openExitCopyStore(localStorage).write(text);
  return text;
}

/** A record holding a scene with the given number of voxels, saved at a given time. */
function recordOf(voxelCount: number, savedAt: number, name?: string): AutosaveRecord {
  const scene = createScene({ x: 8, y: 8, z: 8 }, name);
  for (let x = 0; x < voxelCount; x += 1) scene.grid.setVoxel(x, 0, 0, 1, 1);
  return { project: serializeProject(scene), unsavedChanges: true, savedAt };
}

/** A record holding a valid scene that is too heavy to be displayed. */
function heavyRecord(savedAt: number): AutosaveRecord {
  return {
    project: serializeProject(createCheckerboardScene(HEAVY_CHECKERBOARD_SIZE)),
    unsavedChanges: true,
    savedAt,
  };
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

/**
 * Opens a scene with more voxels than a small scene may hold, above the ground row that
 * `layVoxel` uses.
 */
function openLargeScene(): void {
  const scene = createScene({ x: 32, y: 32, z: 32 }, 'Grande');
  for (let y = 1; scene.grid.voxelCount <= SMALL_SCENE_MAX_VOXELS; y += 1) {
    for (let x = 0; x < 32; x += 1) {
      for (let z = 0; z < 32; z += 1) scene.grid.setVoxel(x, y, z, 1, 1);
    }
  }
  editingStore.getState().openScene(scene);
}

/**
 * Makes the browser drop the writes committed from now on: their transaction is aborted
 * instead of applied, which is what happens to a write started while the page goes
 * away when the browser does not finish it.
 *
 * @returns A function that makes the browser apply writes again.
 */
function dropCommittedWrites(): () => void {
  const commit = vi
    .spyOn(IDBTransaction.prototype, 'commit')
    .mockImplementation(function abort(this: IDBTransaction) {
      this.abort();
    });
  return () => {
    commit.mockRestore();
  };
}

/** Ends the visit and starts the next one: storage stopped, no scene, storage started. */
async function visitAgain(): Promise<void> {
  stopStorage?.();
  editingStore.getState().closeScene();
  await start();
}

beforeEach(() => {
  factory = new IDBFactory();
  localStorage.clear();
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
  test('writes a large scene once the changes pause, not before', async () => {
    await start();
    openLargeScene();
    const voxelCount = openScene()?.grid.voxelCount ?? 0;
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await storedRecord();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(put).not.toHaveBeenCalled();
    expect((await storedScene()).grid.voxelCount).toBe(voxelCount);

    vi.advanceTimersByTime(1);

    expect(put).toHaveBeenCalledTimes(1);
    const saved = await storedScene();
    expect(saved.name).toBe('Grande');
    expect(saved.grid.voxelCount).toBe(voxelCount + 2);
    expect(((await storedRecord()) as AutosaveRecord).unsavedChanges).toBe(true);
  });

  test('writes a small scene a short moment after a change', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }, 'Maison'));
    layVoxel(0);
    vi.advanceTimersByTime(SMALL_SCENE_AUTOSAVE_DELAY_MS - 1);
    layVoxel(1);
    vi.advanceTimersByTime(SMALL_SCENE_AUTOSAVE_DELAY_MS - 1);
    expect(await storedRecord()).toBeUndefined();

    vi.advanceTimersByTime(1);

    const saved = await storedScene();
    expect(saved.name).toBe('Maison');
    expect(saved.grid.voxelCount).toBe(2);
    expect(((await storedRecord()) as AutosaveRecord).unsavedChanges).toBe(true);
  });

  test('writes once for a color being picked, however many changes it makes', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    vi.advanceTimersByTime(SMALL_SCENE_AUTOSAVE_DELAY_MS);
    await storedRecord();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    // A color picker being dragged: a change every few milliseconds.
    for (let red = 0; red < 30; red += 1) {
      openScene()?.palette.setColor(3, { r: red, g: 0, b: 0, a: 255 });
      notifyPaletteEdited();
      vi.advanceTimersByTime(16);
    }
    expect(put).not.toHaveBeenCalled();

    vi.advanceTimersByTime(SMALL_SCENE_AUTOSAVE_DELAY_MS);

    expect(put).toHaveBeenCalledTimes(1);
    expect((await storedScene()).palette.getColor(3).r).toBe(29);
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
    expect(exitCopyText()).toBeNull();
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
    window.dispatchEvent(new Event('pagehide'));
    expect((await storedScene()).grid.voxelCount).toBe(1);
    expect(exitCopyText()).toBeNull();
  });

  test('dates each save after the one it follows, even when the clock went back', async () => {
    // Saved while the clock of the machine was an hour ahead.
    const ahead = Date.now() + 3_600_000;
    await storeRecord(recordOf(1, ahead));
    await start();

    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const first = (await storedRecord()) as AutosaveRecord;
    layVoxel(2);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const second = (await storedRecord()) as AutosaveRecord;

    expect(first.savedAt).toBeGreaterThan(ahead);
    expect(second.savedAt).toBeGreaterThan(first.savedAt);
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

describe('leaving the page', () => {
  test('keeps a change made right before leaving when the browser drops the exit write', async () => {
    // Regression (B1): the write started by the page-exit handler was committed at once,
    // yet the browser aborted it with the page, the next visit found nothing to restore
    // and saved its empty scene over the lost one.
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }, 'Maison'));
    layVoxel(0);
    layVoxel(1);
    const applyWritesAgain = dropCommittedWrites();

    window.dispatchEvent(new Event('pagehide'));
    expect(await storedRecord()).toBeUndefined();
    applyWritesAgain();
    clearToasts();
    vi.mocked(toast.error).mockClear();
    await visitAgain();

    const restored = openScene();
    expect(restored?.name).toBe('Maison');
    expect(restored?.grid.voxelCount).toBe(2);
    expect(restored?.grid.getVoxel(1, 0, 0)).toEqual({ color: 3, step: 1 });
    expect(saveStatusStore.getState().unsavedChanges).toBe(true);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // IndexedDB is brought up to date without waiting for a change, then the copy goes.
    expect((await storedScene()).grid.voxelCount).toBe(2);
    expect(exitCopyText()).toBeNull();

    // The empty scene of a visit that restored nothing was never written.
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    expect((await storedScene()).grid.voxelCount).toBe(2);
  });

  test('keeps the change through a second visit that is left before it wrote anything', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    const applyWritesAgain = dropCommittedWrites();
    window.dispatchEvent(new Event('pagehide'));

    // The next page restores the scene and is left at once: its write is dropped too.
    await visitAgain();
    expect(openScene()?.grid.voxelCount).toBe(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(await storedRecord()).toBeUndefined();
    applyWritesAgain();
    await visitAgain();

    expect(openScene()?.grid.voxelCount).toBe(1);
    expect((await storedScene()).grid.voxelCount).toBe(1);
    expect(exitCopyText()).toBeNull();
  });

  test('copies the scene when the page is left, until IndexedDB confirms the write', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);

    window.dispatchEvent(new Event('pagehide'));

    // Stored when the handler returns, before IndexedDB had the time to answer.
    const copy = exitCopyRecord();
    expect(sceneOf(copy).grid.voxelCount).toBe(1);
    expect(copy.unsavedChanges).toBe(true);
    // The page was only hidden: IndexedDB answers, the copy is no longer needed.
    const stored = (await storedRecord()) as AutosaveRecord;
    expect(stored.savedAt).toBe(copy.savedAt);
    expect(exitCopyText()).toBeNull();
  });

  test('copies a save still on its way to IndexedDB when the page is left', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    const applyWritesAgain = dropCommittedWrites();
    // The delayed save starts, and the page is left before IndexedDB answered.
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    window.dispatchEvent(new Event('pagehide'));

    expect(sceneOf(exitCopyRecord()).grid.voxelCount).toBe(1);
    applyWritesAgain();
    await visitAgain();
    expect(openScene()?.grid.voxelCount).toBe(1);
  });

  test('copies nothing when IndexedDB already holds the scene', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await storedRecord();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    window.dispatchEvent(new Event('pagehide'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(setItem).not.toHaveBeenCalled();
    expect(exitCopyText()).toBeNull();
  });

  test('copies once when the page is hidden then left', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
  });

  test('leaves in place the copy another tab wrote meanwhile', async () => {
    await start();
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    window.dispatchEvent(new Event('pagehide'));
    // Another tab is left before IndexedDB confirmed the write of this one.
    const fromOtherTab = leaveExitCopy(recordOf(5, Date.now() + 1000));

    await storedRecord();

    expect(exitCopyText()).toBe(fromOtherTab);
  });

  test('leaves writing nothing while the saved scene is still being read', async () => {
    await storeRecord(recordOf(2, 100));
    const starting = start();

    // The page is left before the restoration is over: there is nothing to save yet,
    // and what is saved must stay.
    window.dispatchEvent(new Event('pagehide'));
    await starting;

    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(100);
    expect(exitCopyText()).toBeNull();
    expect(openScene()?.grid.voxelCount).toBe(2);
  });

  test('writes a scene too long for the exit copy to IndexedDB only, without a word', async () => {
    await start();
    // One voxel takes 8 characters of the saved text: this scene needs more than the
    // longest exit copy.
    const scene = createScene({ x: 256, y: 16, z: 256 });
    for (let y = 0; scene.grid.voxelCount * 8 <= EXIT_COPY_MAX_LENGTH; y += 1) {
      for (let x = 0; x < 256; x += 1) {
        for (let z = 0; z < 256; z += 1) scene.grid.setVoxel(x, y, z, 1, 1);
      }
    }
    editingStore.getState().openScene(scene);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    window.dispatchEvent(new Event('pagehide'));

    expect(setItem).not.toHaveBeenCalled();
    expect((await storedScene()).grid.voxelCount).toBe(scene.grid.voxelCount);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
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
    await visitAgain();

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
    const copy = leaveExitCopy(recordOf(3, 100));
    const current = createScene({ x: 8, y: 8, z: 8 });
    editingStore.getState().openScene(current);

    await start();

    expect(openScene()).toBe(current);
    // Neither store was used: both are left as they were.
    expect(exitCopyText()).toBe(copy);
  });

  test('restores the exit copy when it is newer than the record of IndexedDB', async () => {
    await storeRecord(recordOf(1, 100, 'Ancienne'));
    leaveExitCopy({ ...recordOf(2, 200, 'Récente'), unsavedChanges: false });

    await start();

    expect(openScene()?.name).toBe('Récente');
    expect(openScene()?.grid.voxelCount).toBe(2);
    expect(saveStatusStore.getState().unsavedChanges).toBe(false);
    // IndexedDB receives that very record, then the copy is removed.
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(200);
    expect((await storedScene()).name).toBe('Récente');
    expect(exitCopyText()).toBeNull();
  });

  test('restores the record of IndexedDB when the exit copy is older, and removes the copy', async () => {
    // Another tab saved after the page that left the copy: the last save wins.
    await storeRecord(recordOf(2, 200, 'Récente'));
    leaveExitCopy(recordOf(1, 100, 'Ancienne'));
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    await start();

    expect(openScene()?.name).toBe('Récente');
    expect(exitCopyText()).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(200);
  });

  test('restores the record of IndexedDB when the exit copy is the same save', async () => {
    // The exit write reached IndexedDB after all.
    const record = recordOf(2, 200);
    await storeRecord(record);
    leaveExitCopy(record);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    await start();

    expect(openScene()?.grid.voxelCount).toBe(2);
    expect(exitCopyText()).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  test('keeps the exit copy when IndexedDB refuses the restored scene', async () => {
    leaveExitCopy(recordOf(2, 200));
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Quota exceeded.', 'QuotaExceededError');
    });

    await start();
    await storedRecord();

    expect(openScene()?.grid.voxelCount).toBe(2);
    // The copy is the only place that holds the scene: it stays for the next visit.
    expect(sceneOf(exitCopyRecord()).grid.voxelCount).toBe(2);
    expect(toast.error).toHaveBeenCalledWith(STORAGE_FULL_MESSAGE, expect.anything());
  });

  test.each<[string, unknown]>([
    ['text that is not a record', 'not json'],
    ['a record of another shape', { project: 12 }],
    ['a scene that is not a project', { ...recordOf(0, 300), project: '{"version":99}' }],
  ])('ignores an exit copy holding %s, without a word', async (_case, copy) => {
    await storeRecord(recordOf(1, 100));
    leaveExitCopy(copy);

    await start();

    // The older but readable record of IndexedDB is restored.
    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(exitCopyText()).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  test('opens nothing and says nothing when only an unreadable exit copy is found', async () => {
    leaveExitCopy('not json');

    await start();

    expect(openScene()).toBeNull();
    expect(exitCopyText()).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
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

  test('restores the exit copy without a message when the record of IndexedDB is unreadable', async () => {
    await storeRecord(42);
    leaveExitCopy(recordOf(2, 200));

    await start();

    expect(openScene()?.grid.voxelCount).toBe(2);
    expect(toast.warning).not.toHaveBeenCalled();
    expect((await storedScene()).grid.voxelCount).toBe(2);
  });

  test('does not replace a save it could not read with its empty first scene', async () => {
    await storeRecord(recordOf(3, 100));
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(() => {
      throw new DOMException('Internal error.', 'UnknownError');
    });

    await start();

    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.warning).mock.calls[0]?.[0]).toContain(
      'lecture refusée par le navigateur',
    );

    // The editor opens its empty first scene: the save that may be valid stays.
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    window.dispatchEvent(new Event('pagehide'));
    expect((await storedScene()).grid.voxelCount).toBe(3);
    expect(exitCopyText()).toBeNull();

    // Once the user has made something of the new scene, it is saved as usual.
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const saved = await storedScene();
    expect(saved.grid.size).toEqual({ x: 32, y: 32, z: 32 });
    expect(saved.grid.voxelCount).toBe(1);
  });
});

describe('restoring a scene too heavy to be displayed', () => {
  test('does not open it, says why, and keeps it saved until the scene is changed', async () => {
    // Regression: the scene was opened and meshed at every start, which froze or
    // crashed the tab before the user could do anything about it.
    await storeRecord(heavyRecord(100));

    await start();

    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(SAVE_TOO_HEAVY_MESSAGE, {
      persistent: true,
      unique: true,
    });
    expect(SAVE_TOO_HEAVY_MESSAGE).toBe(
      "La dernière scène sauvegardée dans le navigateur est trop lourde à afficher (plus de 2,4 millions de faces visibles) et n'a pas été ouverte. Une scène vide est ouverte à la place ; la sauvegarde sera remplacée dès que vous modifierez cette scène.",
    );

    // The editor opens its empty first scene: the heavy save stays.
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    window.dispatchEvent(new Event('pagehide'));
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(100);
    expect(exitCopyText()).toBeNull();

    // Once the user has made something of the new scene, it is saved as usual.
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const saved = await storedScene();
    expect(saved.grid.size).toEqual({ x: 32, y: 32, z: 32 });
    expect(saved.grid.voxelCount).toBe(1);
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBeGreaterThan(100);
  });

  test('does not open it from the exit copy either, nor an older scene in its place', async () => {
    await storeRecord(recordOf(1, 100, 'Ancienne'));
    const copy = leaveExitCopy(heavyRecord(200));
    expect(exitCopyText()).toBe(copy);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    await start();

    // The newest save is the heavy one: opening the older would go back in time.
    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledWith(SAVE_TOO_HEAVY_MESSAGE, {
      persistent: true,
      unique: true,
    });
    // Both stores are left as they were.
    expect(exitCopyText()).toBe(copy);
    expect(put).not.toHaveBeenCalled();
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(100);
  });

  test('dates the scene saved afterwards later than the heavy one it replaces', async () => {
    // Saved while the clock of the machine was an hour ahead.
    const ahead = Date.now() + 3_600_000;
    leaveExitCopy(heavyRecord(ahead));
    await start();
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));

    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    // Otherwise the next start would prefer the heavy exit copy to this scene.
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBeGreaterThan(ahead);
    await visitAgain();
    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(exitCopyText()).toBeNull();
  });
});

describe('the date of a record', () => {
  test.each([
    ['a negative date', -1],
    ['a date that is not a whole number of milliseconds', 1.5],
    ['a date past the largest exact integer', Number.MAX_SAFE_INTEGER + 2],
    ['a date beyond any bound', 1e300],
  ])('refuses a record of IndexedDB carrying %s', async (_case, savedAt) => {
    await storeRecord({ ...recordOf(1, 0), savedAt });

    await start();

    expect(openScene()).toBeNull();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.warning).mock.calls[0]?.[0]).toContain('format inattendu');
  });

  test('refuses an exit copy carrying a date beyond any bound', async () => {
    await storeRecord(recordOf(1, 100));
    leaveExitCopy({ ...recordOf(2, 0), savedAt: 1e300 });

    await start();

    // Accepted, that copy would pass for the newest save for ever.
    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(exitCopyText()).toBeNull();
  });

  test('accepts the latest date there is, and keeps saving a readable record', async () => {
    await storeRecord(recordOf(1, Number.MAX_SAFE_INTEGER));
    await start();
    expect(openScene()?.grid.voxelCount).toBe(1);

    layVoxel(1);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    // Dated one more, the record would be refused at the next start.
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    await visitAgain();
    expect(openScene()?.grid.voxelCount).toBe(2);
    expect(toast.warning).not.toHaveBeenCalled();
  });
});

describe('starting with ?reset in the address', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  test('opens no scene and does not read the saved one, which the next save replaces', async () => {
    await storeRecord(recordOf(2, 100));
    leaveExitCopy(recordOf(3, 200));
    window.history.replaceState(null, '', '/?reset');
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');

    await start();

    expect(openScene()).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(exitCopyText()).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
    // Used once: reloading the page must not start empty again.
    expect(window.location.search).toBe('');
    expect(((await storedRecord()) as AutosaveRecord).savedAt).toBe(100);

    // The editor opens its empty first scene, saved like any new scene.
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const saved = await storedScene();
    expect(saved.grid.size).toEqual({ x: 32, y: 32, z: 32 });
    expect(saved.grid.voxelCount).toBe(0);
  });

  test('gets past a saved scene too heavy to be displayed, without a message', async () => {
    await storeRecord(heavyRecord(100));
    window.history.replaceState(null, '', '/?reset=1');

    await start();
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);

    expect(toast.warning).not.toHaveBeenCalled();
    expect((await storedScene()).grid.voxelCount).toBe(0);
  });

  test('keeps the rest of the address', async () => {
    window.history.replaceState(null, '', '/?ref=portfolio&reset#aide');

    await start();

    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('?ref=portfolio');
    expect(window.location.hash).toBe('#aide');
  });

  test('is seen by both starts when the storage is started twice in a row', async () => {
    // React strict mode mounts the application twice: the second start must not
    // restore the scene because the first one removed the request from the address.
    await storeRecord(recordOf(2, 100));
    window.history.replaceState(null, '', '/?reset');

    const first = startSceneStorage({ indexedDb: factory });
    const second = startSceneStorage({ indexedDb: factory });
    (await first)();
    stopStorage = await second;

    expect(openScene()).toBeNull();
    expect(window.location.search).toBe('');
  });

  test('restores as usual at the next start', async () => {
    await storeRecord(recordOf(2, 100));
    window.history.replaceState(null, '', '/?reset');
    await start();
    editingStore.getState().openScene(createScene({ x: 32, y: 32, z: 32 }));
    layVoxel(0);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    await storedRecord();

    await visitAgain();

    expect(openScene()?.grid.size).toEqual({ x: 32, y: 32, z: 32 });
    expect(openScene()?.grid.voxelCount).toBe(1);
  });

  test('is removed from the address when the browser offers no storage', async () => {
    window.history.replaceState(null, '', '/?reset');

    stopStorage = await startSceneStorage({ indexedDb: undefined });

    expect(openScene()).toBeNull();
    expect(window.location.search).toBe('');
  });

  test('is not mistaken for a parameter that merely looks like it', async () => {
    await storeRecord(recordOf(2, 100));
    window.history.replaceState(null, '', '/?resets=1&noreset');

    await start();

    expect(openScene()?.grid.voxelCount).toBe(2);
    expect(window.location.search).toBe('?resets=1&noreset');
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
    // No copy either: the message said that nothing is kept.
    expect(exitCopyText()).toBeNull();
  }

  test('runs when the browser has no IndexedDB, and says so once', async () => {
    stopStorage = await startSceneStorage({ indexedDb: undefined });

    await expectEditorWorksUnsaved();
  });

  test('runs when merely reading the IndexedDB of the browser throws', async () => {
    // Regression test of B-F10-1: the entry point used to be read before anything was
    // caught, so the start rejected and the editor never showed.
    const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    try {
      // No `indexedDb` option: the storage reads the entry point of the browser.
      stopStorage = await startSceneStorage();
    } finally {
      if (original === undefined) Reflect.deleteProperty(globalThis, 'indexedDB');
      else Object.defineProperty(globalThis, 'indexedDB', original);
    }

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

  test('does not restore an exit copy without IndexedDB', async () => {
    const copy = leaveExitCopy(recordOf(2, 200));

    stopStorage = await startSceneStorage({ indexedDb: undefined });

    expect(openScene()).toBeNull();
    expect(exitCopyText()).toBe(copy);
  });
});

describe('without the exit copy store', () => {
  /** Edits, leaves the page and comes back; the scene must be there, without a message. */
  async function expectSceneKeptThroughIndexedDb(
    exitStorage: Storage | undefined,
  ): Promise<void> {
    stopStorage = await startSceneStorage({ indexedDb: factory, exitStorage });
    editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
    layVoxel(0);
    window.dispatchEvent(new Event('pagehide'));
    await storedRecord();
    stopStorage();
    editingStore.getState().closeScene();

    stopStorage = await startSceneStorage({ indexedDb: factory, exitStorage });

    expect(openScene()?.grid.voxelCount).toBe(1);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  }

  test('saves and restores through IndexedDB when the browser has no localStorage', async () => {
    await expectSceneKeptThroughIndexedDb(undefined);

    expect(localStorage).toHaveLength(0);
  });

  test('saves and restores through IndexedDB when localStorage is full', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded.', 'QuotaExceededError');
    });

    await expectSceneKeptThroughIndexedDb(localStorage);
  });

  test('saves and restores through IndexedDB when localStorage refuses every access', async () => {
    const refuse = (): never => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);

    await expectSceneKeptThroughIndexedDb(localStorage);
  });
});
