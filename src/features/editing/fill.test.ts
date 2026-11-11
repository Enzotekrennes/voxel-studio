/**
 * Unit tests of the Fill tool: the region connected through faces takes the active color
 * and nothing else does, steps are kept, the cases it ignores, undo in one go, and a
 * region of 200 000 voxels walked without recursion.
 */
import { describe, expect, test } from 'vitest';

import { CommandHistory, createCommand, createScene, type Scene } from '../scene';

import { resolveFillEdits } from './fill';
import type { RayHit } from './ray';

/**
 * Describes a ray that reached a voxel from above.
 *
 * @param x - Position of the voxel on the x axis.
 * @param y - Position of the voxel on the y axis.
 * @param z - Position of the voxel on the z axis.
 * @returns The hit.
 */
function hitOn(x: number, y: number, z: number): RayHit {
  return {
    kind: 'voxel',
    voxel: { x, y, z },
    normal: { x: 0, y: 1, z: 0 },
    adjacent: { x, y: y + 1, z },
  };
}

/**
 * Builds a 16³ scene with, on the ground: an L-shaped region of color 5 (steps 1 and 2),
 * a voxel of color 5 that only touches it by an edge, a separate voxel of color 5 further
 * away, and a voxel of color 7 against the region.
 *
 * @returns The scene.
 */
function sceneWithRegions(): Scene {
  const scene = createScene({ x: 16, y: 16, z: 16 });
  const { grid } = scene;
  // The region: a bar along x and a column going up from its end.
  grid.setVoxel(2, 0, 2, 5, 1);
  grid.setVoxel(3, 0, 2, 5, 1);
  grid.setVoxel(4, 0, 2, 5, 2);
  grid.setVoxel(4, 1, 2, 5, 2);
  // Same color, touching (4, 0, 2) by an edge only.
  grid.setVoxel(5, 0, 3, 5, 1);
  // Same color, not touching.
  grid.setVoxel(10, 0, 10, 5, 1);
  // Another color, sharing a face with the region.
  grid.setVoxel(2, 0, 3, 7, 1);
  return scene;
}

describe('region', () => {
  test('recolors the voxels connected through faces, and only them', () => {
    const scene = sceneWithRegions();
    const { grid } = scene;

    const edits = resolveFillEdits(scene, 9, hitOn(3, 0, 2));
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, edits));

    expect(edits).toHaveLength(4);
    expect(grid.getColor(2, 0, 2)).toBe(9);
    expect(grid.getColor(3, 0, 2)).toBe(9);
    expect(grid.getColor(4, 0, 2)).toBe(9);
    expect(grid.getColor(4, 1, 2)).toBe(9);
    // Diagonal neighbor of the same color: not followed.
    expect(grid.getColor(5, 0, 3)).toBe(5);
    // Same color elsewhere: untouched.
    expect(grid.getColor(10, 0, 10)).toBe(5);
    // Neighbor of another color: untouched.
    expect(grid.getColor(2, 0, 3)).toBe(7);
    expect(grid.voxelCount).toBe(7);
  });

  test('keeps the step of every voxel', () => {
    const scene = sceneWithRegions();
    scene.stepCount = 4;
    scene.currentStep = 4;
    const { grid } = scene;

    new CommandHistory(grid).execute(
      createCommand(grid, resolveFillEdits(scene, 9, hitOn(2, 0, 2))),
    );

    expect(grid.getVoxel(2, 0, 2)).toEqual({ color: 9, step: 1 });
    expect(grid.getVoxel(4, 1, 2)).toEqual({ color: 9, step: 2 });
  });

  test('is one command: a single undo gives the region its color back', () => {
    const scene = sceneWithRegions();
    const { grid } = scene;
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, resolveFillEdits(scene, 9, hitOn(4, 1, 2))));

    expect(history.undo()).toBe(true);

    expect(grid.getVoxel(2, 0, 2)).toEqual({ color: 5, step: 1 });
    expect(grid.getVoxel(4, 1, 2)).toEqual({ color: 5, step: 2 });
    expect(history.canUndo).toBe(false);
  });
});

describe('ignored cases', () => {
  test('does nothing when the pointed voxel already has the active color', () => {
    const scene = sceneWithRegions();

    expect(resolveFillEdits(scene, 5, hitOn(3, 0, 2))).toEqual([]);
  });

  test('does nothing on the ground or when nothing is reached', () => {
    const scene = sceneWithRegions();
    const ground: RayHit = {
      kind: 'ground',
      normal: { x: 0, y: 1, z: 0 },
      adjacent: { x: 12, y: 0, z: 12 },
    };

    expect(resolveFillEdits(scene, 9, ground)).toEqual([]);
    expect(resolveFillEdits(scene, 9, null)).toEqual([]);
  });
});

describe('large regions', () => {
  test('fills a region of 200 000 voxels and leaves the rest alone', () => {
    const scene = createScene({ x: 100, y: 21, z: 100 });
    const { grid } = scene;
    for (let z = 0; z < 100; z += 1) {
      for (let y = 0; y < 20; y += 1) {
        for (let x = 0; x < 100; x += 1) grid.setVoxel(x, y, z, 5, 1);
      }
    }
    // A lid of another color above one corner of the slab.
    grid.setVoxel(0, 20, 0, 7, 1);

    const edits = resolveFillEdits(scene, 9, hitOn(50, 19, 50));
    new CommandHistory(grid).execute(createCommand(grid, edits));

    expect(edits).toHaveLength(200_000);
    expect(grid.getColor(0, 0, 0)).toBe(9);
    expect(grid.getColor(99, 19, 99)).toBe(9);
    expect(grid.getColor(0, 20, 0)).toBe(7);
  });

  test('follows a winding path longer than a call stack would allow', () => {
    // A serpentine one voxel wide covering half of a 200 × 200 floor.
    const scene = createScene({ x: 200, y: 1, z: 200 });
    const { grid } = scene;
    let expected = 0;
    for (let z = 0; z < 200; z += 2) {
      for (let x = 0; x < 200; x += 1) {
        grid.setVoxel(x, 0, z, 5, 1);
        expected += 1;
      }
      // Link to the next row, alternately at each end.
      if (z + 2 < 200) {
        grid.setVoxel(z % 4 === 0 ? 199 : 0, 0, z + 1, 5, 1);
        expected += 1;
      }
    }

    const edits = resolveFillEdits(scene, 9, hitOn(0, 0, 0));

    expect(edits).toHaveLength(expected);
  });
});
