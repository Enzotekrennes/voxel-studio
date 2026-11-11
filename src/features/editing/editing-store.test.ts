/**
 * Unit tests of the editing store: default tool and color, selection, the symmetry
 * setting, the box preview and the report of a box refused for its size, session
 * opening, commands, undo and redo going through the store with their published state,
 * and the editing lock that refuses them.
 */
import { describe, expect, test } from 'vitest';

import { createCommand, createScene, type Scene } from '../scene';

import { DEFAULT_ACTIVE_COLOR, DEFAULT_TOOL, createEditingStore } from './editing-store';

/**
 * Creates a store editing a new empty 8³ scene.
 *
 * @returns The store and its scene.
 */
function storeWithScene(): {
  store: ReturnType<typeof createEditingStore>;
  scene: Scene;
} {
  const store = createEditingStore();
  const scene = createScene({ x: 8, y: 8, z: 8 });
  store.getState().openScene(scene);
  return { store, scene };
}

describe('tool and color', () => {
  test('a new store has no session, the default tool and the default color', () => {
    const state = createEditingStore().getState();

    expect(state.session).toBeNull();
    expect(state.activeTool).toBe(DEFAULT_TOOL);
    expect(state.activeColor).toBe(DEFAULT_ACTIVE_COLOR);
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);
  });

  test('selecting a tool and a color updates the state', () => {
    const store = createEditingStore();

    store.getState().setActiveTool('paint');
    store.getState().setActiveColor(255);

    expect(store.getState().activeTool).toBe('paint');
    expect(store.getState().activeColor).toBe(255);
  });

  test.each([0, 256, -1, 1.5, Number.NaN])(
    'rejects the active color %d and keeps the previous one',
    (color) => {
      const store = createEditingStore();
      store.getState().setActiveColor(7);

      expect(() => {
        store.getState().setActiveColor(color);
      }).toThrow(RangeError);
      expect(store.getState().activeColor).toBe(7);
    },
  );
});

describe('symmetry', () => {
  test('is off on every axis in a new store', () => {
    expect(createEditingStore().getState().symmetry).toEqual({
      x: false,
      y: false,
      z: false,
    });
  });

  test('each axis is turned on and off independently', () => {
    const store = createEditingStore();

    store.getState().setSymmetryAxis('x', true);
    store.getState().toggleSymmetryAxis('z');
    expect(store.getState().symmetry).toEqual({ x: true, y: false, z: true });

    store.getState().toggleSymmetryAxis('x');
    store.getState().setSymmetryAxis('y', true);
    expect(store.getState().symmetry).toEqual({ x: false, y: true, z: true });
  });

  test('setting an axis to the value it has publishes nothing', () => {
    const store = createEditingStore();
    let notifications = 0;
    store.subscribe(() => {
      notifications += 1;
    });

    store.getState().setSymmetryAxis('y', false);

    expect(notifications).toBe(0);
  });

  test('is kept when another scene is opened, and can change while editing is locked', () => {
    const { store } = storeWithScene();
    store.getState().setSymmetryAxis('x', true);

    store.getState().openScene(createScene({ x: 4, y: 4, z: 4 }));
    store.getState().setEditLock({ code: 'test/locked', reason: 'Locked by the test.' });
    store.getState().setSymmetryAxis('z', true);

    expect(store.getState().symmetry).toEqual({ x: true, y: false, z: true });
  });
});

describe('box preview', () => {
  const PLAN = {
    region: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0, z: 2 } },
    mirrors: [],
    size: { x: 2, y: 1, z: 3 },
    cellCount: 6,
    exceedsLimit: false,
  };

  test('is published for the interface and dropped when the scene changes', () => {
    const { store } = storeWithScene();
    expect(store.getState().boxPreview).toBeNull();

    store.getState().setBoxPreview(PLAN);
    expect(store.getState().boxPreview).toBe(PLAN);

    store.getState().openScene(createScene({ x: 4, y: 4, z: 4 }));
    expect(store.getState().boxPreview).toBeNull();

    store.getState().setBoxPreview(PLAN);
    store.getState().closeScene();
    expect(store.getState().boxPreview).toBeNull();
  });
});

describe('refused box', () => {
  const TOO_LARGE = {
    region: { min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 70, z: 60 } },
    mirrors: [],
    size: { x: 61, y: 71, z: 61 },
    cellCount: 264_191,
    exceedsLimit: true,
  };

  test('is published for the interface, as a new object at each refusal', () => {
    const { store } = storeWithScene();
    expect(store.getState().refusedBox).toBeNull();

    store.getState().notifyBoxRefused(TOO_LARGE);
    const first = store.getState().refusedBox;
    expect(first).toEqual(TOO_LARGE);

    // The same block refused again must still be seen as a new refusal by subscribers.
    store.getState().notifyBoxRefused(TOO_LARGE);
    expect(store.getState().refusedBox).toEqual(TOO_LARGE);
    expect(store.getState().refusedBox).not.toBe(first);
  });
});

describe('session', () => {
  test('opening a scene starts a session with an empty history and keeps the tool', () => {
    const store = createEditingStore();
    store.getState().setActiveTool('remove');
    const scene = createScene({ x: 8, y: 8, z: 8 });

    store.getState().openScene(scene);

    expect(store.getState().session?.scene).toBe(scene);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().activeTool).toBe('remove');
  });

  test('opening another scene drops the history of the previous one', () => {
    const { store, scene } = storeWithScene();
    store
      .getState()
      .execute(createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));

    store.getState().openScene(createScene({ x: 4, y: 4, z: 4 }));

    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().undo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(1);
  });

  test('without a session, commands, undo and redo do nothing', () => {
    const { store, scene } = storeWithScene();
    const command = createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]);
    store.getState().closeScene();
    const { revision } = store.getState();

    expect(store.getState().execute(command)).toBe(false);
    expect(store.getState().undo()).toBe(false);
    expect(store.getState().redo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(0);
    expect(store.getState().revision).toBe(revision);
  });
});

describe('commands, undo and redo', () => {
  test('three actions undone three times then redone three times', () => {
    const { store, scene } = storeWithScene();
    const { grid } = scene;

    store
      .getState()
      .execute(createCommand(grid, [{ x: 1, y: 0, z: 1, color: 4, step: 1 }]));
    store
      .getState()
      .execute(createCommand(grid, [{ x: 1, y: 0, z: 1, color: 9, step: 1 }]));
    store
      .getState()
      .execute(createCommand(grid, [{ x: 1, y: 0, z: 1, color: 0, step: 0 }]));
    expect(grid.voxelCount).toBe(0);
    expect(store.getState().canUndo).toBe(true);
    expect(store.getState().canRedo).toBe(false);

    expect(store.getState().undo()).toBe(true);
    expect(grid.getColor(1, 0, 1)).toBe(9);
    expect(store.getState().canRedo).toBe(true);
    expect(store.getState().undo()).toBe(true);
    expect(grid.getColor(1, 0, 1)).toBe(4);
    expect(store.getState().undo()).toBe(true);
    expect(grid.voxelCount).toBe(0);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().undo()).toBe(false);

    expect(store.getState().redo()).toBe(true);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().redo()).toBe(true);
    expect(grid.voxelCount).toBe(0);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().redo()).toBe(false);
    expect(store.getState().undo()).toBe(true);
    expect(grid.getColor(1, 0, 1)).toBe(9);
  });

  test('a new command after an undo empties the redo stack', () => {
    const { store, scene } = storeWithScene();
    const { grid } = scene;
    store
      .getState()
      .execute(createCommand(grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    store.getState().undo();

    store
      .getState()
      .execute(createCommand(grid, [{ x: 5, y: 0, z: 5, color: 2, step: 1 }]));

    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().redo()).toBe(false);
  });

  test('the revision grows on each change of the grid, and only then', () => {
    const { store, scene } = storeWithScene();
    const seen: number[] = [];
    store.subscribe((state, previous) => {
      if (state.revision !== previous.revision) seen.push(state.revision);
    });
    const start = store.getState().revision;

    store
      .getState()
      .execute(createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    store.getState().execute(createCommand(scene.grid, []));
    store.getState().undo();
    store.getState().undo();
    store.getState().redo();
    store.getState().setActiveTool('paint');

    expect(seen).toEqual([start + 1, start + 2, start + 3]);
  });

  test('undo and redo are refused during a tool gesture', () => {
    const { store, scene } = storeWithScene();
    store
      .getState()
      .execute(createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));

    store.getState().setStrokeActive(true);
    expect(store.getState().undo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(1);

    store.getState().setStrokeActive(false);
    expect(store.getState().undo()).toBe(true);
    store.getState().setStrokeActive(true);
    expect(store.getState().redo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(0);
  });
});

describe('editing lock', () => {
  const LOCK = { code: 'test/locked', reason: 'Locked by the test.' };

  test('a new store is unlocked and has counted no refusal', () => {
    const state = createEditingStore().getState();

    expect(state.editLock).toBeNull();
    expect(state.refusedEditCount).toBe(0);
  });

  test('execute, undo and redo are refused while locked, and each refusal is counted', () => {
    const { store, scene } = storeWithScene();
    const place = (x: number) =>
      createCommand(scene.grid, [{ x, y: 0, z: 0, color: 1, step: 1 }]);
    store.getState().execute(place(0));
    store.getState().execute(place(1));
    store.getState().undo();
    const revision = store.getState().revision;

    store.getState().setEditLock(LOCK);

    expect(store.getState().editLock).toEqual(LOCK);
    expect(store.getState().execute(place(2))).toBe(false);
    expect(store.getState().undo()).toBe(false);
    expect(store.getState().redo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(1);
    expect(scene.grid.getColor(2, 0, 0)).toBe(0);
    expect(store.getState().revision).toBe(revision);
    expect(store.getState().refusedEditCount).toBe(3);
  });

  test('editing works again once unlocked, with the history intact', () => {
    const { store, scene } = storeWithScene();
    store
      .getState()
      .execute(createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    store.getState().setEditLock(LOCK);
    store.getState().undo();

    store.getState().setEditLock(null);

    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(0);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().refusedEditCount).toBe(1);
  });

  test('a refused click is only counted while editing is locked', () => {
    const store = createEditingStore();

    store.getState().notifyEditRefused();
    expect(store.getState().refusedEditCount).toBe(0);

    store.getState().setEditLock(LOCK);
    store.getState().notifyEditRefused();
    expect(store.getState().refusedEditCount).toBe(1);
  });

  test('locking during a tool gesture is an error and leaves editing unlocked', () => {
    const { store } = storeWithScene();
    store.getState().setStrokeActive(true);

    expect(() => {
      store.getState().setEditLock(LOCK);
    }).toThrow(/tool gesture/);
    expect(store.getState().editLock).toBeNull();
  });
});
