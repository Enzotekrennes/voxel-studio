/**
 * Tests of the pointer controller against a stand-in viewport seen from above: clicks
 * drive the active tool, a drag is one undoable command, the viewport is refreshed after
 * each change, the hover cursor follows the pointer, the active tool and the camera,
 * Alt + click picks a color, and an editing lock refuses clicks and hides the cursor.
 */
import { describe, expect, test, vi } from 'vitest';

import { createScene, type Scene } from '../scene';

import { createEditingStore } from './editing-store';
import { attachEditingController, type EditingViewport } from './pointer-controller';

/** Everything a test needs: the store, the scene and the stand-in viewport. */
interface Setup {
  readonly store: ReturnType<typeof createEditingStore>;
  readonly scene: Scene;
  readonly viewport: EditingViewport;
  readonly setCursor: ReturnType<typeof vi.fn<EditingViewport['setCursor']>>;
  readonly syncChunks: ReturnType<typeof vi.fn<EditingViewport['syncChunks']>>;
  /**
   * Moves the stand-in camera sideways and notifies the controller.
   *
   * @param offsetX - Number of columns the picked column shifts by on the x axis.
   */
  readonly moveCamera: (offsetX: number) => void;
  readonly detach: () => void;
}

/**
 * Creates a 16³ scene holding one voxel of color 5 at (8, 0, 8), opened in a new store
 * and shown by a stand-in viewport that looks straight down: the pointer at
 * (clientX, clientY) picks the column x = clientX, z = clientY.
 *
 * @returns The pieces of the setup, with the controller attached.
 */
function setup(): Setup {
  const store = createEditingStore();
  const scene = createScene({ x: 16, y: 16, z: 16 });
  scene.grid.setVoxel(8, 0, 8, 5, 1);
  store.getState().openScene(scene);
  store.getState().setActiveColor(9);

  const canvas = document.createElement('div');
  // The simulated browser does not implement pointer capture.
  canvas.setPointerCapture = vi.fn();
  const setCursor = vi.fn<EditingViewport['setCursor']>();
  const syncChunks = vi.fn<EditingViewport['syncChunks']>();
  let cameraOffsetX = 0;
  const cameraListeners = new Set<() => void>();
  const viewport: EditingViewport = {
    scene,
    canvas,
    pointerRay: (clientX, clientY) => ({
      origin: { x: clientX + cameraOffsetX + 0.5, y: 100, z: clientY + 0.5 },
      direction: { x: 0, y: -1, z: 0 },
    }),
    setCursor,
    syncChunks,
    onCameraChange: (listener) => {
      cameraListeners.add(listener);
      return () => cameraListeners.delete(listener);
    },
  };
  const moveCamera = (offsetX: number): void => {
    cameraOffsetX = offsetX;
    for (const listener of cameraListeners) listener();
  };
  const detach = attachEditingController(viewport, store);
  return { store, scene, viewport, setCursor, syncChunks, moveCamera, detach };
}

/**
 * Sends a pointer event to the canvas of a viewport.
 *
 * @param viewport - Viewport whose canvas receives the event.
 * @param type - Event type, for example `pointerdown`.
 * @param x - Column picked on the x axis.
 * @param z - Column picked on the z axis.
 * @param button - Mouse button of the event; the left one by default.
 * @param altKey - Whether the Alt key is held; not by default.
 */
function pointer(
  viewport: EditingViewport,
  type: string,
  x: number,
  z: number,
  button = 0,
  altKey = false,
): void {
  viewport.canvas.dispatchEvent(
    new PointerEvent(type, { pointerId: 1, button, clientX: x, clientY: z, altKey }),
  );
}

describe('clicks', () => {
  test('a left click with Add lays a voxel on the ground, undone by the store', () => {
    const { store, scene, viewport, syncChunks } = setup();

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(scene.grid.getVoxel(2, 0, 3)).toEqual({ color: 9, step: 1 });
    expect(syncChunks).toHaveBeenCalled();
    expect(store.getState().canUndo).toBe(true);

    syncChunks.mockClear();
    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.getColor(2, 0, 3)).toBe(0);
    expect(syncChunks).toHaveBeenCalled();

    syncChunks.mockClear();
    expect(store.getState().redo()).toBe(true);
    expect(scene.grid.getColor(2, 0, 3)).toBe(9);
    expect(syncChunks).toHaveBeenCalled();
  });

  test('a left click with Add on a voxel stacks one on the pointed face', () => {
    const { scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 8, 8);
    pointer(viewport, 'pointerup', 8, 8);

    expect(scene.grid.getVoxel(8, 1, 8)).toEqual({ color: 9, step: 1 });
  });

  test('Remove then Paint act on the pointed voxel', () => {
    const { store, scene, viewport } = setup();
    scene.grid.setVoxel(4, 0, 4, 5, 1);

    store.getState().setActiveTool('remove');
    pointer(viewport, 'pointerdown', 8, 8);
    pointer(viewport, 'pointerup', 8, 8);
    store.getState().setActiveTool('paint');
    pointer(viewport, 'pointerdown', 4, 4);
    pointer(viewport, 'pointerup', 4, 4);

    expect(scene.grid.getColor(8, 0, 8)).toBe(0);
    expect(scene.grid.getVoxel(4, 0, 4)).toEqual({ color: 9, step: 1 });
  });

  test('the other mouse buttons do not edit', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 2, 3, 2);
    pointer(viewport, 'pointerup', 2, 3, 2);
    pointer(viewport, 'pointerdown', 2, 3, 1);
    pointer(viewport, 'pointerup', 2, 3, 1);

    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
  });

  test('a click that changes nothing records no command', () => {
    const { store, viewport } = setup();
    store.getState().setActiveTool('remove');

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(store.getState().canUndo).toBe(false);
  });

  test('nothing is edited when the store edits another scene, or none', () => {
    const { store, scene, viewport } = setup();

    store.getState().openScene(createScene({ x: 16, y: 16, z: 16 }));
    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);
    store.getState().closeScene();
    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(scene.grid.voxelCount).toBe(1);
  });
});

describe('drag', () => {
  test('a drag lays its voxels as it goes and is one command', () => {
    const { store, scene, viewport, syncChunks } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    expect(store.getState().strokeActive).toBe(true);
    pointer(viewport, 'pointermove', 2, 1);
    expect(scene.grid.getColor(2, 0, 1)).toBe(9);
    expect(syncChunks).toHaveBeenCalledTimes(2);
    pointer(viewport, 'pointermove', 2, 1);
    pointer(viewport, 'pointermove', 3, 1);
    pointer(viewport, 'pointerup', 3, 1);

    expect(store.getState().strokeActive).toBe(false);
    expect(scene.grid.voxelCount).toBe(4);

    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
  });

  test('releasing another button during the drag does not end it', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointerup', 1, 1, 2);
    pointer(viewport, 'pointermove', 2, 1);
    pointer(viewport, 'pointerup', 2, 1);

    expect(scene.grid.voxelCount).toBe(3);
    store.getState().undo();
    expect(scene.grid.voxelCount).toBe(1);
  });

  test('a cancelled pointer ends the drag and keeps what was laid as one command', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 2, 1);
    pointer(viewport, 'pointercancel', 2, 1);
    pointer(viewport, 'pointermove', 5, 5);

    expect(scene.grid.voxelCount).toBe(3);
    expect(store.getState().strokeActive).toBe(false);
    store.getState().undo();
    expect(scene.grid.voxelCount).toBe(1);
  });

  test('detaching during a drag records it and stops listening', () => {
    const { store, scene, viewport, detach } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    detach();
    pointer(viewport, 'pointermove', 2, 1);
    pointer(viewport, 'pointerdown', 6, 6);

    expect(scene.grid.voxelCount).toBe(2);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().canUndo).toBe(true);
  });
});

describe('hover cursor', () => {
  test('previews the voxel Add would place, in the active color of the palette', () => {
    const { scene, viewport, setCursor } = setup();

    pointer(viewport, 'pointermove', 8, 8);

    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 8, y: 1, z: 8 },
      fill: scene.palette.getColor(9),
      outline: 'default',
    });
  });

  test('is not sent again while it stays on the same cell', () => {
    const { viewport, setCursor } = setup();

    pointer(viewport, 'pointermove', 2, 3);
    pointer(viewport, 'pointermove', 2, 3);

    expect(setCursor).toHaveBeenCalledTimes(1);
  });

  test('follows the active tool without waiting for a pointer move', () => {
    const { store, viewport, setCursor } = setup();
    pointer(viewport, 'pointermove', 8, 8);

    store.getState().setActiveTool('remove');

    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 8, y: 0, z: 8 },
      fill: null,
      outline: 'delete',
    });
  });

  test('moves to the next cell after a click and after an undo', () => {
    const { store, viewport, setCursor } = setup();

    pointer(viewport, 'pointermove', 2, 3);
    pointer(viewport, 'pointerdown', 2, 3);
    expect(setCursor).toHaveBeenLastCalledWith(null);
    pointer(viewport, 'pointerup', 2, 3);
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({ cell: { x: 2, y: 1, z: 3 } }),
    );

    store.getState().undo();
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({ cell: { x: 2, y: 0, z: 3 } }),
    );
  });

  test('is hidden when the pointer leaves the canvas or reaches nothing', () => {
    const { store, viewport, setCursor } = setup();

    pointer(viewport, 'pointermove', 2, 3);
    pointer(viewport, 'pointerleave', 2, 3);
    expect(setCursor).toHaveBeenLastCalledWith(null);

    store.getState().setActiveTool('paint');
    pointer(viewport, 'pointermove', 8, 8);
    pointer(viewport, 'pointermove', 40, 40);
    expect(setCursor).toHaveBeenLastCalledWith(null);
  });
});

describe('color picker', () => {
  test('Alt + left click takes the color of the pointed voxel and edits nothing', () => {
    const { store, scene, viewport, syncChunks } = setup();

    pointer(viewport, 'pointerdown', 8, 8, 0, true);
    pointer(viewport, 'pointerup', 8, 8, 0, true);

    expect(store.getState().activeColor).toBe(5);
    expect(scene.grid.voxelCount).toBe(1);
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
    expect(scene.grid.getColor(8, 1, 8)).toBe(0);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().strokeActive).toBe(false);
    expect(syncChunks).not.toHaveBeenCalled();
  });

  test('Alt + left click on the ground keeps the active color and lays no voxel', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 2, 3, 0, true);
    pointer(viewport, 'pointerup', 2, 3, 0, true);

    expect(store.getState().activeColor).toBe(9);
    expect(scene.grid.voxelCount).toBe(1);
  });

  test('a drag started with Alt paints nothing along the way', () => {
    const { scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 8, 8, 0, true);
    pointer(viewport, 'pointermove', 3, 3, 0, true);
    pointer(viewport, 'pointerup', 3, 3, 0, true);

    expect(scene.grid.voxelCount).toBe(1);
  });
});

describe('editing lock', () => {
  const LOCK = { code: 'test/locked', reason: 'Locked by the test.' };

  test('a click edits nothing while editing is locked, and the refusal is counted', () => {
    const { store, scene, viewport } = setup();
    store.getState().setEditLock(LOCK);

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().refusedEditCount).toBe(1);
  });

  test('the color picker is refused too while editing is locked', () => {
    const { store, viewport } = setup();
    store.getState().setEditLock(LOCK);

    pointer(viewport, 'pointerdown', 8, 8, 0, true);

    expect(store.getState().activeColor).toBe(9);
    expect(store.getState().refusedEditCount).toBe(1);
  });

  test('a right click is not reported as a refused edit', () => {
    const { store, viewport } = setup();
    store.getState().setEditLock(LOCK);

    pointer(viewport, 'pointerdown', 2, 3, 2);

    expect(store.getState().refusedEditCount).toBe(0);
  });

  test('the hover cursor is hidden while locked and comes back when unlocked', () => {
    const { store, viewport, setCursor } = setup();
    pointer(viewport, 'pointermove', 2, 3);
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({ cell: { x: 2, y: 0, z: 3 } }),
    );

    store.getState().setEditLock(LOCK);
    expect(setCursor).toHaveBeenLastCalledWith(null);

    setCursor.mockClear();
    pointer(viewport, 'pointermove', 4, 4);
    expect(setCursor).not.toHaveBeenCalled();

    store.getState().setEditLock(null);
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({ cell: { x: 4, y: 0, z: 4 } }),
    );
  });
});

describe('camera moves', () => {
  test('the hover cursor follows the camera under a still pointer', () => {
    const { viewport, setCursor, moveCamera } = setup();
    pointer(viewport, 'pointermove', 2, 3);

    moveCamera(4);

    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({ cell: { x: 6, y: 0, z: 3 } }),
    );
  });

  test('a camera move does not touch the viewport when the pointer is outside', () => {
    const { setCursor, moveCamera } = setup();

    moveCamera(4);

    expect(setCursor).not.toHaveBeenCalled();
  });

  test('camera moves are no longer followed once the controller is detached', () => {
    const { viewport, setCursor, moveCamera, detach } = setup();
    pointer(viewport, 'pointermove', 2, 3);
    detach();
    setCursor.mockClear();

    moveCamera(4);

    expect(setCursor).not.toHaveBeenCalled();
  });
});
