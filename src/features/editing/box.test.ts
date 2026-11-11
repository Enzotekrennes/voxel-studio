/**
 * Unit tests of the Box tool: the solid block between two corners with its volume, color
 * and step, undo in one go, clipping at the borders of the grid, filled cells left as
 * they are, mirror images, the bound on the size of a box and the corner a ray designates.
 */
import { describe, expect, test } from 'vitest';

import { CommandHistory, createCommand, createScene, type Scene } from '../scene';

import { MAX_BOX_VOXELS, planBox, resolveBoxCorner, resolveBoxEdits } from './box';
import { NO_SYMMETRY } from './symmetry';

/**
 * Builds an empty 16³ scene on step 3 of 3.
 *
 * @returns The scene.
 */
function emptyScene(): Scene {
  const scene = createScene({ x: 16, y: 16, z: 16 });
  scene.stepCount = 3;
  scene.currentStep = 3;
  return scene;
}

/**
 * Creates the box between two corners and records it in a new history.
 *
 * @param scene - Scene to edit.
 * @param start - First corner.
 * @param end - Opposite corner.
 * @param symmetry - Axes whose mirror is on; none by default.
 * @returns The history holding the command of the box, when it changed something.
 */
function createBox(
  scene: Scene,
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
  symmetry = NO_SYMMETRY,
): CommandHistory {
  const history = new CommandHistory(scene.grid);
  history.execute(
    createCommand(scene.grid, resolveBoxEdits(scene, 9, start, end, symmetry)),
  );
  return history;
}

describe('solid block', () => {
  test('fills every cell between the two corners with the active color and current step', () => {
    const scene = emptyScene();
    const { grid } = scene;

    createBox(scene, { x: 2, y: 0, z: 3 }, { x: 5, y: 2, z: 4 });

    expect(grid.voxelCount).toBe(4 * 3 * 2);
    for (let z = 3; z <= 4; z += 1) {
      for (let y = 0; y <= 2; y += 1) {
        for (let x = 2; x <= 5; x += 1) {
          expect(grid.getVoxel(x, y, z)).toEqual({ color: 9, step: 3 });
        }
      }
    }
  });

  test('the corners can be given in any order', () => {
    const scene = emptyScene();

    createBox(scene, { x: 5, y: 2, z: 3 }, { x: 2, y: 0, z: 4 });

    expect(scene.grid.voxelCount).toBe(24);
    expect(scene.grid.getColor(2, 0, 3)).toBe(9);
    expect(scene.grid.getColor(5, 2, 4)).toBe(9);
  });

  test('a drag over the ground gives a slab one voxel high', () => {
    const scene = emptyScene();

    createBox(scene, { x: 1, y: 0, z: 1 }, { x: 4, y: 0, z: 3 });

    expect(scene.grid.voxelCount).toBe(12);
    expect(scene.grid.getColor(2, 1, 2)).toBe(0);
  });

  test('is one command: a single undo removes the whole block, redo brings it back', () => {
    const scene = emptyScene();
    const history = createBox(scene, { x: 2, y: 0, z: 3 }, { x: 5, y: 2, z: 4 });

    expect(history.undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(0);
    expect(history.canUndo).toBe(false);

    expect(history.redo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(24);
  });

  test('leaves the cells already filled as they are, color and step', () => {
    const scene = emptyScene();
    const { grid } = scene;
    grid.setVoxel(3, 0, 3, 5, 1);

    const history = createBox(scene, { x: 2, y: 0, z: 3 }, { x: 5, y: 0, z: 3 });

    expect(grid.getVoxel(3, 0, 3)).toEqual({ color: 5, step: 1 });
    expect(grid.voxelCount).toBe(4);
    history.undo();
    expect(grid.voxelCount).toBe(1);
    expect(grid.getVoxel(3, 0, 3)).toEqual({ color: 5, step: 1 });
  });
});

describe('clipping at the borders', () => {
  test('creates only the part of the block inside the grid, without error', () => {
    const scene = emptyScene();
    const { grid } = scene;

    createBox(scene, { x: 14, y: 0, z: 13 }, { x: 40, y: 20, z: 300 });

    // x 14 to 15, y 0 to 15, z 13 to 15.
    expect(grid.voxelCount).toBe(2 * 16 * 3);
    expect(grid.getColor(15, 15, 15)).toBe(9);
    expect(grid.getColor(13, 0, 13)).toBe(0);
  });

  test('clips on the low side too', () => {
    const scene = emptyScene();

    createBox(scene, { x: -5, y: 0, z: -2 }, { x: 1, y: 0, z: 0 });

    expect(scene.grid.voxelCount).toBe(2);
  });

  test('a block entirely outside the grid creates nothing', () => {
    const scene = emptyScene();

    expect(
      resolveBoxEdits(scene, 9, { x: 16, y: 0, z: 0 }, { x: 20, y: 0, z: 5 }),
    ).toEqual([]);
    expect(
      planBox(scene.grid.size, { x: 16, y: 0, z: 0 }, { x: 20, y: 0, z: 5 }),
    ).toBeNull();
  });
});

describe('symmetry', () => {
  test.each([
    ['x', { x: 13, y: 0, z: 2 }, { x: 14, y: 1, z: 4 }],
    ['y', { x: 1, y: 14, z: 2 }, { x: 2, y: 15, z: 4 }],
    ['z', { x: 1, y: 0, z: 11 }, { x: 2, y: 1, z: 13 }],
  ] as const)('the %s axis creates the mirror block too', (axis, min, max) => {
    const scene = emptyScene();
    const { grid } = scene;

    const history = createBox(
      scene,
      { x: 1, y: 0, z: 2 },
      { x: 2, y: 1, z: 4 },
      {
        ...NO_SYMMETRY,
        [axis]: true,
      },
    );

    expect(grid.voxelCount).toBe(2 * 12);
    expect(grid.getVoxel(min.x, min.y, min.z)).toEqual({ color: 9, step: 3 });
    expect(grid.getVoxel(max.x, max.y, max.z)).toEqual({ color: 9, step: 3 });
    history.undo();
    expect(grid.voxelCount).toBe(0);
  });

  test('all three axes create the eight images', () => {
    const scene = emptyScene();

    createBox(
      scene,
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1 },
      {
        x: true,
        y: true,
        z: true,
      },
    );

    expect(scene.grid.voxelCount).toBe(8 * 8);
    expect(scene.grid.getColor(15, 15, 15)).toBe(9);
    expect(scene.grid.getColor(14, 0, 15)).toBe(9);
  });

  test('a block that crosses the mirror plane counts its shared cells once', () => {
    const scene = emptyScene();
    const { grid } = scene;

    // x 6 to 8 mirrored on x gives x 7 to 9: together x 6 to 9.
    const history = createBox(
      scene,
      { x: 6, y: 0, z: 0 },
      { x: 8, y: 0, z: 0 },
      {
        ...NO_SYMMETRY,
        x: true,
      },
    );

    expect(grid.voxelCount).toBe(4);
    history.undo();
    expect(grid.voxelCount).toBe(0);
  });

  test('a block that is its own mirror image is planned once', () => {
    const plan = planBox(
      { x: 16, y: 16, z: 16 },
      { x: 6, y: 0, z: 0 },
      { x: 9, y: 0, z: 0 },
      {
        ...NO_SYMMETRY,
        x: true,
      },
    );

    expect(plan?.mirrors).toEqual([]);
    expect(plan?.cellCount).toBe(4);
  });
});

describe('plan of a box', () => {
  test('gives the clipped block, its dimensions and its mirror images', () => {
    const plan = planBox(
      { x: 16, y: 16, z: 16 },
      { x: 3, y: 0, z: 14 },
      { x: 1, y: 2, z: 20 },
      { ...NO_SYMMETRY, x: true },
    );

    expect(plan).toEqual({
      region: { min: { x: 1, y: 0, z: 14 }, max: { x: 3, y: 2, z: 15 } },
      mirrors: [{ min: { x: 12, y: 0, z: 14 }, max: { x: 14, y: 2, z: 15 } }],
      size: { x: 3, y: 3, z: 2 },
      cellCount: 36,
      exceedsLimit: false,
    });
  });
});

describe('bound on the size of a box', () => {
  test('a box above the bound is flagged and creates nothing', () => {
    const scene = createScene({ x: 128, y: 128, z: 128 });
    const start = { x: 0, y: 0, z: 0 };
    const end = { x: 127, y: 127, z: 127 };

    expect(planBox(scene.grid.size, start, end)?.exceedsLimit).toBe(true);
    expect(resolveBoxEdits(scene, 9, start, end)).toEqual([]);
  });

  test('the bound counts the mirror images', () => {
    const size = { x: 128, y: 128, z: 128 };
    const start = { x: 0, y: 0, z: 0 };
    // 64 × 64 × 64 cells: exactly the bound alone, twice the bound with one mirror.
    const end = { x: 63, y: 63, z: 63 };

    const alone = planBox(size, start, end);
    const mirrored = planBox(size, start, end, { ...NO_SYMMETRY, x: true });

    expect(alone?.cellCount).toBe(MAX_BOX_VOXELS);
    expect(alone?.exceedsLimit).toBe(false);
    expect(mirrored?.exceedsLimit).toBe(true);
  });
});

describe('corner designated by a ray', () => {
  const DOWN = { x: 0, y: -1, z: 0 };

  test('is the ground cell under the pointer, or the cell on top of a voxel', () => {
    const scene = emptyScene();
    scene.grid.setVoxel(8, 0, 8, 5, 1);

    expect(resolveBoxCorner(scene.grid, { x: 2.5, y: 100, z: 3.5 }, DOWN)).toEqual({
      x: 2,
      y: 0,
      z: 3,
    });
    expect(resolveBoxCorner(scene.grid, { x: 8.5, y: 100, z: 8.5 }, DOWN)).toEqual({
      x: 8,
      y: 1,
      z: 8,
    });
  });

  test('is the cell against the side of a voxel', () => {
    const scene = emptyScene();
    scene.grid.setVoxel(8, 0, 8, 5, 1);

    const corner = resolveBoxCorner(
      scene.grid,
      { x: 100, y: 0.5, z: 8.5 },
      { x: -1, y: 0, z: 0 },
    );

    expect(corner).toEqual({ x: 9, y: 0, z: 8 });
  });

  test('past the edges of the grid, is the cell of the ground plane under the pointer', () => {
    const scene = emptyScene();

    expect(resolveBoxCorner(scene.grid, { x: 40.5, y: 100, z: -3.5 }, DOWN)).toEqual({
      x: 40,
      y: 0,
      z: -4,
    });
  });

  test('is nothing when the ray points at the sky', () => {
    const scene = emptyScene();

    expect(
      resolveBoxCorner(scene.grid, { x: 40.5, y: 5, z: 3.5 }, { x: 0, y: 1, z: 0 }),
    ).toBeNull();
    expect(
      resolveBoxCorner(scene.grid, { x: 40.5, y: 5, z: 3.5 }, { x: 1, y: 0, z: 0 }),
    ).toBeNull();
  });
});
