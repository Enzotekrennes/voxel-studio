/**
 * Unit tests of the ray traversal: face hit on each axis and in each direction, nearest
 * voxel first, ground hit, rays starting outside or inside the grid, rays parallel to the
 * axes and rays that reach nothing.
 */
import { describe, expect, test } from 'vitest';

import { VoxelGrid } from '../scene';

import { castRay } from './ray';

/**
 * Builds a 16³ grid holding a single voxel in its middle, at (8, 8, 8).
 *
 * @returns The grid.
 */
function gridWithCenterVoxel(): VoxelGrid {
  const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
  grid.setVoxel(8, 8, 8, 5, 1);
  return grid;
}

describe('hitting a voxel', () => {
  test.each([
    { from: [30, 8.5, 8.5], toward: [-1, 0, 0], normal: [1, 0, 0] },
    { from: [-30, 8.5, 8.5], toward: [1, 0, 0], normal: [-1, 0, 0] },
    { from: [8.5, 30, 8.5], toward: [0, -1, 0], normal: [0, 1, 0] },
    { from: [8.5, -30, 8.5], toward: [0, 1, 0], normal: [0, -1, 0] },
    { from: [8.5, 8.5, 30], toward: [0, 0, -1], normal: [0, 0, 1] },
    { from: [8.5, 8.5, -30], toward: [0, 0, 1], normal: [0, 0, -1] },
  ] as const)(
    'a ray along $toward enters by the face of normal $normal',
    ({ from, toward, normal }) => {
      const hit = castRay(
        gridWithCenterVoxel(),
        { x: from[0], y: from[1], z: from[2] },
        { x: toward[0], y: toward[1], z: toward[2] },
      );

      expect(hit).toEqual({
        kind: 'voxel',
        voxel: { x: 8, y: 8, z: 8 },
        normal: { x: normal[0], y: normal[1], z: normal[2] },
        adjacent: { x: 8 + normal[0], y: 8 + normal[1], z: 8 + normal[2] },
      });
    },
  );

  test('an oblique ray reports the face it actually crosses', () => {
    const grid = gridWithCenterVoxel();

    // Aims at the point (9, 8.5, 8.2) of the +x face, coming from above and in front.
    const hit = castRay(grid, { x: 19, y: 13.5, z: 12.2 }, { x: -10, y: -5, z: -4 });

    expect(hit).toMatchObject({
      kind: 'voxel',
      voxel: { x: 8, y: 8, z: 8 },
      normal: { x: 1, y: 0, z: 0 },
    });
  });

  test('the direction need not be normalized', () => {
    const grid = gridWithCenterVoxel();
    const origin = { x: 8.5, y: 20, z: 8.5 };

    expect(castRay(grid, origin, { x: 0, y: -0.001, z: 0 })).toEqual(
      castRay(grid, origin, { x: 0, y: -500, z: 0 }),
    );
  });

  test('the nearest voxel on the ray wins', () => {
    const grid = gridWithCenterVoxel();
    grid.setVoxel(12, 8, 8, 2, 1);
    grid.setVoxel(3, 8, 8, 2, 1);

    const hit = castRay(grid, { x: 20, y: 8.5, z: 8.5 }, { x: -1, y: 0, z: 0 });

    expect(hit).toMatchObject({ voxel: { x: 12, y: 8, z: 8 } });
  });

  test('a ray starting inside the grid hits from there, ignoring voxels behind it', () => {
    const grid = gridWithCenterVoxel();
    grid.setVoxel(2, 8, 8, 2, 1);

    const hit = castRay(grid, { x: 5.5, y: 8.5, z: 8.5 }, { x: 1, y: 0, z: 0 });

    expect(hit).toMatchObject({
      voxel: { x: 8, y: 8, z: 8 },
      normal: { x: -1, y: 0, z: 0 },
    });
  });

  test('a voxel on the grid border is hit on its outer face, with an adjacent cell outside', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    grid.setVoxel(15, 15, 15, 1, 1);

    const fromTheSide = castRay(grid, { x: 40, y: 15.5, z: 15.5 }, { x: -1, y: 0, z: 0 });
    const fromAbove = castRay(grid, { x: 15.5, y: 40, z: 15.5 }, { x: 0, y: -1, z: 0 });

    expect(fromTheSide).toMatchObject({
      voxel: { x: 15, y: 15, z: 15 },
      normal: { x: 1, y: 0, z: 0 },
      adjacent: { x: 16, y: 15, z: 15 },
    });
    expect(fromAbove).toMatchObject({
      normal: { x: 0, y: 1, z: 0 },
      adjacent: { x: 15, y: 16, z: 15 },
    });
  });

  test('a voxel lying on the ground is hit before the ground', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    grid.setVoxel(4, 0, 4, 1, 1);

    const hit = castRay(grid, { x: 4.5, y: 10, z: 4.5 }, { x: 0, y: -1, z: 0 });

    expect(hit).toMatchObject({
      kind: 'voxel',
      voxel: { x: 4, y: 0, z: 4 },
      adjacent: { x: 4, y: 1, z: 4 },
    });
  });

  test('works across chunk boundaries in a large grid', () => {
    const grid = new VoxelGrid({ x: 256, y: 64, z: 256 });
    grid.setVoxel(200, 40, 131, 9, 1);

    const hit = castRay(grid, { x: -50, y: 40.5, z: 131.5 }, { x: 1, y: 0, z: 0 });

    expect(hit).toMatchObject({
      voxel: { x: 200, y: 40, z: 131 },
      normal: { x: -1, y: 0, z: 0 },
    });
  });
});

describe('hitting the ground', () => {
  test('a vertical ray over an empty column reaches the ground cell below it', () => {
    const grid = gridWithCenterVoxel();

    const hit = castRay(grid, { x: 3.2, y: 50, z: 12.9 }, { x: 0, y: -1, z: 0 });

    expect(hit).toEqual({
      kind: 'ground',
      normal: { x: 0, y: 1, z: 0 },
      adjacent: { x: 3, y: 0, z: 12 },
    });
  });

  test('an oblique ray from outside the grid reaches the ground inside the footprint', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });

    // Reaches y = 0 at (10.5, 0, 2.5).
    const hit = castRay(grid, { x: 30.5, y: 10, z: 22.5 }, { x: -2, y: -1, z: -2 });

    expect(hit).toEqual({
      kind: 'ground',
      normal: { x: 0, y: 1, z: 0 },
      adjacent: { x: 10, y: 0, z: 2 },
    });
  });

  test('a ray starting inside the grid reaches the ground', () => {
    const grid = gridWithCenterVoxel();

    const hit = castRay(grid, { x: 1.5, y: 3.5, z: 1.5 }, { x: 0.5, y: -1, z: 0 });

    expect(hit).toMatchObject({ kind: 'ground', adjacent: { x: 3, y: 0, z: 1 } });
  });

  test('a ray reaching the table outside the footprint hits nothing', () => {
    const grid = gridWithCenterVoxel();

    expect(castRay(grid, { x: 20.5, y: 10, z: 8.5 }, { x: 0, y: -1, z: 0 })).toBeNull();
    // Crosses a corner of the grid volume, then lands beyond the footprint.
    expect(castRay(grid, { x: 10, y: 6, z: 8.5 }, { x: 1, y: -0.5, z: 0 })).toBeNull();
  });

  test('a ray going up through the ground plane does not count as a ground hit', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });

    expect(castRay(grid, { x: 8.5, y: -5, z: 8.5 }, { x: 0, y: 1, z: 0 })).toBeNull();
  });
});

describe('reaching nothing', () => {
  const grid = gridWithCenterVoxel();

  test('a ray that misses the grid', () => {
    expect(castRay(grid, { x: 40, y: 40, z: 40 }, { x: 1, y: 0, z: 0 })).toBeNull();
    expect(castRay(grid, { x: -5, y: 8.5, z: 30 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });

  test('a ray pointing away from the grid', () => {
    expect(castRay(grid, { x: 30, y: 8.5, z: 8.5 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });

  test('a ray crossing the grid through empty cells only, without going down', () => {
    expect(castRay(grid, { x: -5, y: 2.5, z: 2.5 }, { x: 1, y: 0, z: 0 })).toBeNull();
    expect(castRay(grid, { x: 2.5, y: 2.5, z: -5 }, { x: 0, y: 0.2, z: 1 })).toBeNull();
  });

  test('a ray parallel to an axis, lying outside the grid on another axis', () => {
    expect(castRay(grid, { x: 8.5, y: 30, z: 8.5 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });

  test('a null or non-finite direction', () => {
    const origin = { x: 8.5, y: 30, z: 8.5 };

    expect(castRay(grid, origin, { x: 0, y: 0, z: 0 })).toBeNull();
    expect(castRay(grid, origin, { x: Number.NaN, y: -1, z: 0 })).toBeNull();
    expect(castRay(grid, origin, { x: 0, y: -Infinity, z: 0 })).toBeNull();
  });

  test('a ray starting inside a filled voxel', () => {
    expect(castRay(grid, { x: 8.5, y: 8.5, z: 8.5 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });
});
