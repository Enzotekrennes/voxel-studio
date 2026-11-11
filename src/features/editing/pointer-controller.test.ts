/**
 * Tests of the pointer controller against a stand-in viewport seen from above: clicks
 * drive the active tool, a drag is one undoable command (dropped, with nothing written to
 * the new scene, when the scene is closed or replaced before its release), the viewport
 * is refreshed after each change, the hover cursor follows the pointer, the active tool
 * and the camera,
 * Alt + click picks a color, an editing lock refuses clicks and hides the cursor, the Box
 * tool spans a block previewed during the drag and created at the release (Escape drops
 * it; a block above the size limit creates nothing and is reported), the Fill tool
 * recolors a region in one click, and symmetry mirrors edits, cursor and planes.
 */
import { describe, expect, test, vi } from 'vitest';

import { createScene, setSceneSteps, type Scene, type Vec3 } from '../scene';

import type { BoxPlan } from './box';
import { createEditingStore } from './editing-store';
import { attachEditingController, type EditingViewport } from './pointer-controller';

/** Everything a test needs: the store, the scene and the stand-in viewport. */
interface Setup {
  readonly store: ReturnType<typeof createEditingStore>;
  readonly scene: Scene;
  readonly viewport: EditingViewport;
  readonly setCursor: ReturnType<typeof vi.fn<EditingViewport['setCursor']>>;
  readonly syncChunks: ReturnType<typeof vi.fn<EditingViewport['syncChunks']>>;
  readonly setSymmetryPlanes: ReturnType<
    typeof vi.fn<NonNullable<EditingViewport['setSymmetryPlanes']>>
  >;
  /**
   * Moves the stand-in camera sideways and notifies the controller.
   *
   * @param offsetX - Number of columns the picked column shifts by on the x axis.
   */
  readonly moveCamera: (offsetX: number) => void;
  readonly detach: () => void;
}

/**
 * Creates a scene holding one voxel of color 5 at (8, 0, 8), opened in a new store and
 * shown by a stand-in viewport that looks straight down: the pointer at
 * (clientX, clientY) picks the column x = clientX, z = clientY.
 *
 * @param size - Size of the grid in voxels, at most 100 high (the rays start at
 *   y = 100); 16³ by default.
 * @returns The pieces of the setup, with the controller attached.
 */
function setup(size: Vec3 = { x: 16, y: 16, z: 16 }): Setup {
  const store = createEditingStore();
  const scene = createScene(size);
  scene.grid.setVoxel(8, 0, 8, 5, 1);
  store.getState().openScene(scene);
  store.getState().setActiveColor(9);

  const canvas = document.createElement('div');
  // The simulated browser does not implement pointer capture.
  canvas.setPointerCapture = vi.fn();
  const setCursor = vi.fn<EditingViewport['setCursor']>();
  const syncChunks = vi.fn<EditingViewport['syncChunks']>();
  const setSymmetryPlanes = vi.fn<NonNullable<EditingViewport['setSymmetryPlanes']>>();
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
    setSymmetryPlanes,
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
  return {
    store,
    scene,
    viewport,
    setCursor,
    syncChunks,
    setSymmetryPlanes,
    moveCamera,
    detach,
  };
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

describe('scene replaced during a drag', () => {
  /**
   * Creates the scene that replaces the one of {@link setup} in the middle of a drag:
   * same size, one voxel of color 3 at (8, 0, 8), where the first scene has its own.
   *
   * @returns The replacement scene, not opened yet.
   */
  function replacementScene(): Scene {
    const replacement = createScene({ x: 16, y: 16, z: 16 });
    replacement.grid.setVoxel(8, 0, 8, 3, 1);
    return replacement;
  }

  test.each(['add', 'remove', 'paint'] as const)(
    'openScene during a drag with %s leaves the new scene and its history untouched',
    (tool) => {
      const { store, viewport } = setup();
      const replacement = replacementScene();
      store.getState().setActiveTool(tool);

      pointer(viewport, 'pointerdown', 8, 8);
      store.getState().openScene(replacement);
      pointer(viewport, 'pointermove', 9, 8);
      pointer(viewport, 'pointerup', 9, 8);

      expect(replacement.grid.voxelCount).toBe(1);
      expect(replacement.grid.getVoxel(8, 0, 8)).toEqual({ color: 3, step: 1 });
      expect(store.getState().canUndo).toBe(false);
      expect(store.getState().strokeActive).toBe(false);
    },
  );

  test('openScene during a mirrored drag writes no mirror voxel to the new scene either', () => {
    const { store, viewport } = setup();
    const replacement = replacementScene();
    store.getState().setSymmetryAxis('x', true);

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointermove', 3, 3);
    store.getState().openScene(replacement);
    pointer(viewport, 'pointerup', 3, 3);

    expect(replacement.grid.voxelCount).toBe(1);
    expect(replacement.grid.getColor(2, 0, 3)).toBe(0);
    expect(replacement.grid.getColor(13, 0, 3)).toBe(0);
    expect(store.getState().canUndo).toBe(false);
  });

  test('openScene on a smaller scene during a drag raises no error and writes nothing', () => {
    const { store, viewport } = setup();
    const smaller = createScene({ x: 4, y: 4, z: 4 });
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      errors.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 12, 12);
    store.getState().openScene(smaller);
    pointer(viewport, 'pointerup', 12, 12);
    window.removeEventListener('error', onError);

    expect(errors).toEqual([]);
    expect(smaller.grid.voxelCount).toBe(0);
    expect(store.getState().canUndo).toBe(false);
  });

  test('detaching after openScene during a drag records nothing on the new scene', () => {
    const { store, viewport, detach } = setup();
    const replacement = replacementScene();

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 2, 1);
    store.getState().openScene(replacement);
    detach();

    expect(replacement.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().strokeActive).toBe(false);
  });

  test('closeScene during a drag drops it: the release records nothing', () => {
    const { store, viewport } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    store.getState().closeScene();
    pointer(viewport, 'pointerup', 1, 1);

    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().strokeActive).toBe(false);
  });

  test('the same scene opened again during a drag still records the stroke', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 1, 1);
    store.getState().openScene(scene);
    pointer(viewport, 'pointerup', 1, 1);

    expect(scene.grid.voxelCount).toBe(2);
    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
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

describe('box', () => {
  test('a drag between two corners creates a solid block at the release, as one command', () => {
    const { store, scene, viewport } = setup();
    setSceneSteps(scene, 2, 2);
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    expect(store.getState().strokeActive).toBe(true);
    pointer(viewport, 'pointermove', 3, 2);
    // Nothing is written before the release.
    expect(scene.grid.voxelCount).toBe(1);
    pointer(viewport, 'pointerup', 3, 2);

    expect(store.getState().strokeActive).toBe(false);
    expect(scene.grid.voxelCount).toBe(1 + 3 * 2);
    for (const [x, z] of [
      [1, 1],
      [2, 1],
      [3, 1],
      [1, 2],
      [2, 2],
      [3, 2],
    ] as const) {
      expect(scene.grid.getVoxel(x, 0, z)).toEqual({ color: 9, step: 2 });
    }

    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
  });

  test('the far corner is the cell pointed at the release, without a move before it', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointerup', 2, 4);

    expect(scene.grid.voxelCount).toBe(1 + 2 * 4);
  });

  test('releasing on top of a voxel raises the block and keeps that voxel as it is', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 6, 8);
    pointer(viewport, 'pointermove', 8, 8);
    pointer(viewport, 'pointerup', 8, 8);

    // x 6 to 8, y 0 to 1: six cells, one of them already filled.
    expect(scene.grid.voxelCount).toBe(6);
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
    expect(scene.grid.getVoxel(6, 1, 8)).toEqual({ color: 9, step: 1 });
    store.getState().undo();
    expect(scene.grid.voxelCount).toBe(1);
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
  });

  test('a drag past the edge of the grid creates the part inside it, without error', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 14, 14);
    pointer(viewport, 'pointermove', 40, 20);
    pointer(viewport, 'pointerup', 40, 20);

    expect(scene.grid.voxelCount).toBe(1 + 2 * 2);
    expect(scene.grid.getColor(15, 0, 15)).toBe(9);
  });

  test('the block is previewed during the drag, in the viewport and in the store', () => {
    const { store, scene, viewport, setCursor } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 1, y: 0, z: 1 },
      size: { x: 1, y: 1, z: 1 },
      fill: scene.palette.getColor(9),
      outline: 'default',
    });

    pointer(viewport, 'pointermove', 3, 2);
    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 1, y: 0, z: 1 },
      size: { x: 3, y: 1, z: 2 },
      fill: scene.palette.getColor(9),
      outline: 'default',
    });
    expect(store.getState().boxPreview).toMatchObject({
      size: { x: 3, y: 1, z: 2 },
      cellCount: 6,
      exceedsLimit: false,
    });

    pointer(viewport, 'pointerup', 3, 2);
    expect(store.getState().boxPreview).toBeNull();
    // Back to the hover cursor: the first corner of the next box, on top of the block.
    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 3, y: 1, z: 2 },
      fill: scene.palette.getColor(9),
      outline: 'default',
    });
  });

  test('a cancelled pointer drops the box', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 3, 2);
    pointer(viewport, 'pointercancel', 3, 2);

    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().boxPreview).toBeNull();
    expect(store.getState().canUndo).toBe(false);
  });

  test('Escape during a drag drops the box, and the rest of the drag creates nothing', () => {
    const { store, scene, viewport, setCursor } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 3, 2);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escape);

    expect(escape.defaultPrevented).toBe(true);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().boxPreview).toBeNull();
    // Back to the hover cursor of a single cell.
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ size: expect.anything() as unknown }),
    );

    pointer(viewport, 'pointermove', 4, 4);
    pointer(viewport, 'pointerup', 4, 4);
    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
  });

  test('Escape leaves other gestures and an idle controller alone', () => {
    const { store, scene, viewport } = setup();

    const idle = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);

    pointer(viewport, 'pointerdown', 2, 2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(store.getState().strokeActive).toBe(true);
    pointer(viewport, 'pointerup', 2, 2);
    expect(scene.grid.getColor(2, 0, 2)).toBe(9);
  });

  test('detaching stops listening to Escape', () => {
    const { store, viewport, detach } = setup();
    store.getState().setActiveTool('box');
    detach();

    pointer(viewport, 'pointerdown', 1, 1);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });

  test('detaching during a drag drops the box', () => {
    const { store, scene, viewport, detach } = setup();
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 3, 2);
    detach();

    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().boxPreview).toBeNull();
  });

  test('a block above the size limit creates nothing and is reported once, at the release', () => {
    const { store, scene, viewport } = setup({ x: 100, y: 100, z: 100 });
    // A pillar of 70 voxels: from the ground cell (60, 60) to its top, the block spans
    // 61 × 71 × 61 = 264 191 cells, above the limit of 262 144.
    for (let y = 0; y < 70; y += 1) scene.grid.setVoxel(0, y, 0, 7, 1);
    const voxelCount = scene.grid.voxelCount;
    store.getState().setActiveTool('box');
    const refusals: (BoxPlan | null)[] = [];
    store.subscribe((state, previous) => {
      if (state.refusedBox !== previous.refusedBox) refusals.push(state.refusedBox);
    });

    pointer(viewport, 'pointerdown', 60, 60);
    pointer(viewport, 'pointermove', 0, 0);
    expect(store.getState().boxPreview).toMatchObject({
      size: { x: 61, y: 71, z: 61 },
      cellCount: 264_191,
      exceedsLimit: true,
    });
    // The drag itself reports nothing: the preview already says it.
    expect(refusals).toEqual([]);
    pointer(viewport, 'pointerup', 0, 0);

    expect(scene.grid.voxelCount).toBe(voxelCount);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().boxPreview).toBeNull();
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({
      size: { x: 61, y: 71, z: 61 },
      cellCount: 264_191,
      exceedsLimit: true,
    });
  });

  test('a created block, and a block above the limit dropped with Escape, are not reported', () => {
    const { store, scene, viewport } = setup({ x: 100, y: 100, z: 100 });
    for (let y = 0; y < 70; y += 1) scene.grid.setVoxel(0, y, 0, 7, 1);
    store.getState().setActiveTool('box');

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointerup', 3, 2);
    expect(store.getState().canUndo).toBe(true);

    pointer(viewport, 'pointerdown', 60, 60);
    pointer(viewport, 'pointermove', 0, 0);
    expect(store.getState().boxPreview?.exceedsLimit).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    pointer(viewport, 'pointerup', 0, 0);

    expect(store.getState().refusedBox).toBeNull();
  });

  test('with symmetry, the mirror block is previewed and created in the same command', () => {
    const { store, scene, viewport, setCursor } = setup();
    store.getState().setActiveTool('box');
    store.getState().setSymmetryAxis('x', true);

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 2, 2);
    expect(setCursor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cell: { x: 1, y: 0, z: 1 },
        size: { x: 2, y: 1, z: 2 },
        mirrors: [{ x: 13, y: 0, z: 1 }],
      }),
    );
    pointer(viewport, 'pointerup', 2, 2);

    expect(scene.grid.voxelCount).toBe(1 + 4 + 4);
    expect(scene.grid.getColor(14, 0, 2)).toBe(9);
    store.getState().undo();
    expect(scene.grid.voxelCount).toBe(1);
  });

  test('a press edits nothing while editing is locked', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('box');
    store.getState().setEditLock({ code: 'test/locked', reason: 'Locked by the test.' });

    pointer(viewport, 'pointerdown', 1, 1);
    pointer(viewport, 'pointermove', 3, 2);
    pointer(viewport, 'pointerup', 3, 2);

    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().strokeActive).toBe(false);
    expect(store.getState().boxPreview).toBeNull();
    expect(store.getState().refusedEditCount).toBe(1);
  });
});

describe('fill', () => {
  test('a click recolors the region of the pointed voxel, as one command', () => {
    const { store, scene, viewport, syncChunks } = setup();
    scene.grid.setVoxel(9, 0, 8, 5, 1);
    scene.grid.setVoxel(12, 0, 12, 5, 1);
    store.getState().setActiveTool('fill');
    syncChunks.mockClear();

    pointer(viewport, 'pointerdown', 8, 8);
    expect(scene.grid.getColor(8, 0, 8)).toBe(9);
    expect(scene.grid.getColor(9, 0, 8)).toBe(9);
    expect(scene.grid.getColor(12, 0, 12)).toBe(5);
    expect(syncChunks).toHaveBeenCalled();
    expect(store.getState().strokeActive).toBe(false);
    pointer(viewport, 'pointerup', 8, 8);

    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.getColor(8, 0, 8)).toBe(5);
    expect(scene.grid.getColor(9, 0, 8)).toBe(5);
    expect(store.getState().canUndo).toBe(false);
  });

  test('is not mirrored by the symmetry setting', () => {
    const { store, scene, viewport } = setup();
    scene.grid.setVoxel(7, 0, 8, 6, 1);
    store.getState().setActiveTool('fill');
    store.getState().setSymmetryAxis('x', true);

    pointer(viewport, 'pointerdown', 8, 8);
    pointer(viewport, 'pointerup', 8, 8);

    expect(scene.grid.getColor(8, 0, 8)).toBe(9);
    expect(scene.grid.getColor(7, 0, 8)).toBe(6);
  });

  test('a click on the ground, or on a voxel of the active color, records nothing', () => {
    const { store, viewport } = setup();
    store.getState().setActiveTool('fill');

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);
    store.getState().setActiveColor(5);
    pointer(viewport, 'pointerdown', 8, 8);
    pointer(viewport, 'pointerup', 8, 8);

    expect(store.getState().canUndo).toBe(false);
  });

  test('a click edits nothing while editing is locked', () => {
    const { store, scene, viewport } = setup();
    store.getState().setActiveTool('fill');
    store.getState().setEditLock({ code: 'test/locked', reason: 'Locked by the test.' });

    pointer(viewport, 'pointerdown', 8, 8);

    expect(scene.grid.getColor(8, 0, 8)).toBe(5);
    expect(store.getState().refusedEditCount).toBe(1);
  });
});

describe('symmetry', () => {
  test('a click with Add also places the mirror voxel, and undo removes both', () => {
    const { store, scene, viewport } = setup();
    store.getState().setSymmetryAxis('x', true);

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(scene.grid.getVoxel(2, 0, 3)).toEqual({ color: 9, step: 1 });
    expect(scene.grid.getVoxel(13, 0, 3)).toEqual({ color: 9, step: 1 });
    expect(scene.grid.voxelCount).toBe(3);

    expect(store.getState().undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
    expect(store.getState().canUndo).toBe(false);
  });

  test('axes combine: x and z place four voxels', () => {
    const { store, scene, viewport } = setup();
    store.getState().setSymmetryAxis('x', true);
    store.getState().setSymmetryAxis('z', true);

    pointer(viewport, 'pointerdown', 2, 3);
    pointer(viewport, 'pointerup', 2, 3);

    expect(scene.grid.voxelCount).toBe(5);
    expect(scene.grid.getColor(13, 0, 12)).toBe(9);
  });

  test('a stroke keeps the symmetry it started with', () => {
    const { store, scene, viewport } = setup();

    pointer(viewport, 'pointerdown', 2, 3);
    store.getState().setSymmetryAxis('x', true);
    pointer(viewport, 'pointermove', 3, 3);
    pointer(viewport, 'pointerup', 3, 3);

    expect(scene.grid.voxelCount).toBe(3);
    expect(scene.grid.getColor(12, 0, 3)).toBe(0);
  });

  test('the hover cursor shows the mirror cells', () => {
    const { store, scene, viewport, setCursor } = setup();
    pointer(viewport, 'pointermove', 2, 3);

    store.getState().setSymmetryAxis('x', true);

    expect(setCursor).toHaveBeenLastCalledWith({
      cell: { x: 2, y: 0, z: 3 },
      fill: scene.palette.getColor(9),
      outline: 'default',
      mirrors: [{ x: 13, y: 0, z: 3 }],
    });
  });

  test('the viewport shows the mirror planes of the active axes', () => {
    const { store, setSymmetryPlanes, detach } = setup();
    expect(setSymmetryPlanes).toHaveBeenLastCalledWith({ x: false, y: false, z: false });

    store.getState().setSymmetryAxis('x', true);
    expect(setSymmetryPlanes).toHaveBeenLastCalledWith({ x: true, y: false, z: false });
    store.getState().setSymmetryAxis('z', true);
    expect(setSymmetryPlanes).toHaveBeenLastCalledWith({ x: true, y: false, z: true });

    detach();
    expect(setSymmetryPlanes).toHaveBeenLastCalledWith({ x: false, y: false, z: false });
  });

  test('a viewport that cannot draw the planes still mirrors the edits', () => {
    const { store, scene, viewport, detach } = setup();
    detach();
    const plainViewport: EditingViewport = {
      scene: viewport.scene,
      canvas: viewport.canvas,
      pointerRay: (clientX, clientY) => viewport.pointerRay(clientX, clientY),
      setCursor: () => undefined,
      syncChunks: () => undefined,
      onCameraChange: () => () => undefined,
    };
    attachEditingController(plainViewport, store);

    store.getState().setSymmetryAxis('x', true);
    pointer(plainViewport, 'pointerdown', 2, 3);
    pointer(plainViewport, 'pointerup', 2, 3);

    expect(scene.grid.voxelCount).toBe(3);
  });
});
