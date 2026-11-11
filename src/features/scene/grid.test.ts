/**
 * Unit tests of the voxel grid: size limits, reading and writing voxels, bounds,
 * counting (in total and per build step), iteration and tracking of modified chunks.
 */
import { describe, expect, test } from 'vitest';

import { EMPTY_VOXEL, VoxelGrid, chunkLocalIndex } from './grid';
import { sceneErrorCode } from './test-support';

describe('scene size', () => {
  test('accepts the smallest and the largest sizes', () => {
    expect(new VoxelGrid({ x: 1, y: 1, z: 1 }).size).toEqual({ x: 1, y: 1, z: 1 });
    expect(new VoxelGrid({ x: 256, y: 256, z: 256 }).chunkCounts).toEqual({
      x: 8,
      y: 8,
      z: 8,
    });
  });

  test('rounds the number of chunks up on each axis', () => {
    expect(new VoxelGrid({ x: 32, y: 33, z: 100 }).chunkCounts).toEqual({
      x: 1,
      y: 2,
      z: 4,
    });
  });

  test.each([
    { x: 0, y: 32, z: 32 },
    { x: 32, y: 300, z: 32 },
    { x: 32, y: 32, z: 257 },
    { x: -4, y: 32, z: 32 },
    { x: 16.5, y: 32, z: 32 },
    { x: Number.NaN, y: 32, z: 32 },
  ])('rejects the size $x x $y x $z', (size) => {
    expect(sceneErrorCode(() => new VoxelGrid(size))).toBe('INVALID_SIZE');
  });
});

describe('reading and writing voxels', () => {
  test('a new grid is empty everywhere', () => {
    const grid = new VoxelGrid({ x: 40, y: 40, z: 40 });

    expect(grid.voxelCount).toBe(0);
    expect(grid.getVoxel(0, 0, 0)).toEqual(EMPTY_VOXEL);
    expect(grid.getColor(39, 39, 39)).toBe(0);
    expect(grid.getStep(39, 39, 39)).toBe(0);
  });

  test('a written voxel is read back with its color and step, others stay empty', () => {
    const grid = new VoxelGrid({ x: 100, y: 100, z: 100 });

    grid.setVoxel(70, 5, 33, 255, 65535);

    expect(grid.getVoxel(70, 5, 33)).toEqual({ color: 255, step: 65535 });
    expect(grid.getColor(70, 5, 33)).toBe(255);
    expect(grid.getStep(70, 5, 33)).toBe(65535);
    expect(grid.getVoxel(69, 5, 33)).toEqual(EMPTY_VOXEL);
    expect(grid.getVoxel(6, 5, 1)).toEqual(EMPTY_VOXEL);
  });

  test('repainting, changing the step and emptying update the cell and the count', () => {
    const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
    grid.setVoxel(1, 2, 3, 4, 1);
    grid.setVoxel(7, 7, 7, 9, 1);
    expect(grid.voxelCount).toBe(2);

    grid.setVoxel(1, 2, 3, 5, 2);
    expect(grid.getVoxel(1, 2, 3)).toEqual({ color: 5, step: 2 });
    expect(grid.voxelCount).toBe(2);

    grid.setVoxel(1, 2, 3, 0, 0);
    expect(grid.getVoxel(1, 2, 3)).toEqual(EMPTY_VOXEL);
    expect(grid.voxelCount).toBe(1);
  });

  test('chunks are allocated on first write only', () => {
    const grid = new VoxelGrid({ x: 64, y: 32, z: 32 });
    expect(grid.getChunk(0, 0, 0)).toBeUndefined();

    grid.setVoxel(40, 0, 0, 0, 0);
    expect(grid.getChunk(1, 0, 0)).toBeUndefined();

    grid.setVoxel(40, 1, 2, 7, 3);
    const chunk = grid.getChunk(1, 0, 0);
    expect(chunk?.colors[chunkLocalIndex(8, 1, 2)]).toBe(7);
    expect(chunk?.steps[chunkLocalIndex(8, 1, 2)]).toBe(3);
    expect(grid.getChunk(0, 0, 0)).toBeUndefined();
    expect(grid.getChunk(2, 0, 0)).toBeUndefined();
  });

  test.each([
    { color: 256, step: 1, code: 'INVALID_COLOR_INDEX' },
    { color: -1, step: 1, code: 'INVALID_COLOR_INDEX' },
    { color: 1.5, step: 1, code: 'INVALID_COLOR_INDEX' },
    { color: 1, step: 0, code: 'INVALID_STEP' },
    { color: 1, step: 65536, code: 'INVALID_STEP' },
    { color: 1, step: 2.5, code: 'INVALID_STEP' },
    { color: 0, step: 3, code: 'INVALID_STEP' },
  ])(
    'rejects color $color with step $step and leaves the cell unchanged',
    ({ color, step, code }) => {
      const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
      grid.setVoxel(0, 0, 0, 2, 1);

      expect(
        sceneErrorCode(() => {
          grid.setVoxel(0, 0, 0, color, step);
        }),
      ).toBe(code);
      expect(grid.getVoxel(0, 0, 0)).toEqual({ color: 2, step: 1 });
    },
  );
});

describe('bounds', () => {
  const grid = new VoxelGrid({ x: 10, y: 20, z: 30 });

  test('contains the corners and nothing beyond, nor fractional positions', () => {
    expect(grid.contains(0, 0, 0)).toBe(true);
    expect(grid.contains(9, 19, 29)).toBe(true);
    expect(grid.contains(10, 0, 0)).toBe(false);
    expect(grid.contains(0, 20, 0)).toBe(false);
    expect(grid.contains(0, 0, 30)).toBe(false);
    expect(grid.contains(-1, 0, 0)).toBe(false);
    expect(grid.contains(0.5, 0, 0)).toBe(false);
  });

  test('reading outside the grid gives an empty voxel', () => {
    expect(grid.getColor(-1, 0, 0)).toBe(0);
    expect(grid.getStep(10, 0, 0)).toBe(0);
    expect(grid.getVoxel(0, 0, 30)).toEqual(EMPTY_VOXEL);
  });

  test.each([
    [10, 0, 0],
    [0, -1, 0],
    [0, 0, 30],
    [1.5, 0, 0],
  ])('writing at (%d, %d, %d) is rejected', (x, y, z) => {
    const target = new VoxelGrid({ x: 10, y: 20, z: 30 });

    expect(
      sceneErrorCode(() => {
        target.setVoxel(x, y, z, 1, 1);
      }),
    ).toBe('OUT_OF_BOUNDS');
    expect(target.voxelCount).toBe(0);
  });

  test('linear index and position convert both ways', () => {
    expect(grid.voxelIndex(0, 0, 0)).toBe(0);
    expect(grid.voxelIndex(3, 4, 5)).toBe(3 + 10 * (4 + 20 * 5));
    expect(grid.voxelPosition(grid.voxelIndex(9, 19, 29))).toEqual({
      x: 9,
      y: 19,
      z: 29,
    });
    expect(grid.voxelPosition(grid.voxelIndex(3, 4, 5))).toEqual({ x: 3, y: 4, z: 5 });
  });

  test('index and position conversions reject values outside the grid', () => {
    expect(sceneErrorCode(() => grid.voxelIndex(10, 0, 0))).toBe('OUT_OF_BOUNDS');
    expect(sceneErrorCode(() => grid.voxelPosition(-1))).toBe('OUT_OF_BOUNDS');
    expect(sceneErrorCode(() => grid.voxelPosition(10 * 20 * 30))).toBe('OUT_OF_BOUNDS');
    expect(sceneErrorCode(() => grid.voxelPosition(1.5))).toBe('OUT_OF_BOUNDS');
  });
});

describe('iteration over filled voxels', () => {
  test('yields every filled voxel once, across chunks, and no emptied one', () => {
    const grid = new VoxelGrid({ x: 70, y: 40, z: 33 });
    grid.setVoxel(0, 0, 0, 1, 1);
    grid.setVoxel(69, 39, 32, 2, 2);
    grid.setVoxel(31, 32, 0, 3, 3);
    grid.setVoxel(5, 5, 5, 4, 1);
    grid.setVoxel(5, 5, 5, 0, 0);

    const voxels = [...grid.filledVoxels()].sort((a, b) => a.color - b.color);

    expect(voxels).toEqual([
      { x: 0, y: 0, z: 0, color: 1, step: 1 },
      { x: 69, y: 39, z: 32, color: 2, step: 2 },
      { x: 31, y: 32, z: 0, color: 3, step: 3 },
    ]);
    expect(grid.voxelCount).toBe(3);
  });

  test('yields nothing for an empty grid', () => {
    expect([...new VoxelGrid({ x: 64, y: 64, z: 64 }).filledVoxels()]).toEqual([]);
  });
});

describe('modified chunks', () => {
  test('a write flags its chunk until it is acknowledged', () => {
    const grid = new VoxelGrid({ x: 96, y: 96, z: 96 });
    expect(grid.listDirtyChunks()).toEqual([]);

    grid.setVoxel(40, 70, 10, 1, 1);

    expect(grid.listDirtyChunks()).toEqual([{ cx: 1, cy: 2, cz: 0 }]);
    expect(grid.listDirtyChunks()).toEqual([{ cx: 1, cy: 2, cz: 0 }]);

    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());
    expect(grid.listDirtyChunks()).toEqual([]);
  });

  test('acknowledging some chunks leaves the others flagged', () => {
    const grid = new VoxelGrid({ x: 96, y: 32, z: 32 });
    grid.setVoxel(10, 10, 10, 1, 1);
    grid.setVoxel(80, 10, 10, 1, 1);

    grid.acknowledgeDirtyChunks([
      { cx: 0, cy: 0, cz: 0 },
      { cx: 9, cy: 9, cz: 9 },
    ]);

    expect(grid.listDirtyChunks()).toEqual([{ cx: 2, cy: 0, cz: 0 }]);
  });

  test('writing the value a cell already holds flags nothing', () => {
    const grid = new VoxelGrid({ x: 32, y: 32, z: 32 });
    grid.setVoxel(1, 1, 1, 6, 2);
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());

    grid.setVoxel(1, 1, 1, 6, 2);
    grid.setVoxel(2, 2, 2, 0, 0);

    expect(grid.listDirtyChunks()).toEqual([]);
  });

  test('repainting, changing the step and emptying each flag the chunk again', () => {
    const grid = new VoxelGrid({ x: 32, y: 32, z: 32 });
    const writes: [color: number, step: number][] = [
      [1, 1],
      [2, 1],
      [2, 5],
      [0, 0],
    ];

    for (const [color, step] of writes) {
      grid.setVoxel(4, 4, 4, color, step);
      expect(grid.listDirtyChunks()).toEqual([{ cx: 0, cy: 0, cz: 0 }]);
      grid.acknowledgeDirtyChunks(grid.listDirtyChunks());
    }
  });

  /**
   * Builds a 3x3x3-chunk grid with one voxel in the middle of every chunk, all
   * acknowledged, so that every neighbor of the center chunk is allocated and clean.
   *
   * @returns The prepared grid.
   */
  function gridWithAllChunksAllocated(): VoxelGrid {
    const grid = new VoxelGrid({ x: 96, y: 96, z: 96 });
    for (const cx of [0, 1, 2]) {
      for (const cy of [0, 1, 2]) {
        for (const cz of [0, 1, 2]) {
          grid.setVoxel(cx * 32 + 16, cy * 32 + 16, cz * 32 + 16, 1, 1);
        }
      }
    }
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());
    return grid;
  }

  test.each([
    { position: [32, 48, 48], neighbor: { cx: 0, cy: 1, cz: 1 } },
    { position: [63, 48, 48], neighbor: { cx: 2, cy: 1, cz: 1 } },
    { position: [48, 32, 48], neighbor: { cx: 1, cy: 0, cz: 1 } },
    { position: [48, 63, 48], neighbor: { cx: 1, cy: 2, cz: 1 } },
    { position: [48, 48, 32], neighbor: { cx: 1, cy: 1, cz: 0 } },
    { position: [48, 48, 63], neighbor: { cx: 1, cy: 1, cz: 2 } },
  ] as const)(
    'a voxel on a chunk face at $position also flags the facing neighbor only',
    ({ position: [x, y, z], neighbor }) => {
      const grid = gridWithAllChunksAllocated();

      grid.setVoxel(x, y, z, 3, 1);

      const dirty = grid.listDirtyChunks();
      expect(dirty).toHaveLength(2);
      expect(dirty).toContainEqual({ cx: 1, cy: 1, cz: 1 });
      expect(dirty).toContainEqual(neighbor);
    },
  );

  test('a voxel on a chunk edge flags the two facing neighbors and the edge neighbor', () => {
    const grid = gridWithAllChunksAllocated();

    grid.setVoxel(32, 63, 48, 3, 1);

    const dirty = grid.listDirtyChunks();
    expect(dirty).toHaveLength(4);
    expect(dirty).toContainEqual({ cx: 1, cy: 1, cz: 1 });
    expect(dirty).toContainEqual({ cx: 0, cy: 1, cz: 1 });
    expect(dirty).toContainEqual({ cx: 1, cy: 2, cz: 1 });
    expect(dirty).toContainEqual({ cx: 0, cy: 2, cz: 1 });
  });

  test('a voxel in a chunk corner flags the seven chunks that touch it', () => {
    const grid = gridWithAllChunksAllocated();

    grid.setVoxel(32, 32, 32, 3, 1);

    const dirty = grid.listDirtyChunks();
    expect(dirty).toHaveLength(8);
    for (const cx of [0, 1]) {
      for (const cy of [0, 1]) {
        for (const cz of [0, 1]) expect(dirty).toContainEqual({ cx, cy, cz });
      }
    }
  });

  test('emptying a corner voxel flags the corner neighbor too', () => {
    const grid = gridWithAllChunksAllocated();
    grid.setVoxel(63, 63, 63, 3, 1);
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());

    grid.setVoxel(63, 63, 63, 0, 0);

    expect(grid.listDirtyChunks()).toContainEqual({ cx: 2, cy: 2, cz: 2 });
  });

  test('emptying a border voxel flags the neighbor too', () => {
    const grid = gridWithAllChunksAllocated();
    grid.setVoxel(63, 40, 40, 3, 1);
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());

    grid.setVoxel(63, 40, 40, 0, 0);

    expect(grid.listDirtyChunks()).toContainEqual({ cx: 2, cy: 1, cz: 1 });
  });

  test('a voxel inside a chunk flags no neighbor', () => {
    const grid = gridWithAllChunksAllocated();

    grid.setVoxel(40, 40, 40, 3, 1);

    expect(grid.listDirtyChunks()).toEqual([{ cx: 1, cy: 1, cz: 1 }]);
  });

  test('a border voxel next to an unallocated chunk or the scene edge flags only its own chunk', () => {
    const grid = new VoxelGrid({ x: 64, y: 32, z: 32 });

    grid.setVoxel(31, 0, 0, 1, 1);

    expect(grid.listDirtyChunks()).toEqual([{ cx: 0, cy: 0, cz: 0 }]);
    expect(grid.getChunk(1, 0, 0)).toBeUndefined();
  });
});

describe('voxel count per build step', () => {
  test('follows voxels that are added, repainted, moved to another step and removed', () => {
    const grid = new VoxelGrid({ x: 64, y: 64, z: 64 });
    grid.setVoxel(0, 0, 0, 5, 1);
    grid.setVoxel(40, 40, 40, 5, 1);
    grid.setVoxel(1, 0, 0, 6, 3);
    expect([1, 2, 3].map((step) => grid.countVoxelsOfStep(step))).toEqual([2, 0, 1]);

    // A repaint keeps the step: the counts do not move.
    grid.setVoxel(0, 0, 0, 9, 1);
    expect([1, 2, 3].map((step) => grid.countVoxelsOfStep(step))).toEqual([2, 0, 1]);

    grid.setVoxel(40, 40, 40, 5, 2);
    expect([1, 2, 3].map((step) => grid.countVoxelsOfStep(step))).toEqual([1, 1, 1]);

    grid.setVoxel(1, 0, 0, 0, 0);
    expect([1, 2, 3].map((step) => grid.countVoxelsOfStep(step))).toEqual([1, 1, 0]);
    expect(grid.voxelCount).toBe(2);
  });

  test('writing the content a cell already holds counts nothing twice', () => {
    const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
    grid.setVoxel(2, 2, 2, 5, 4);
    grid.setVoxel(2, 2, 2, 5, 4);

    expect(grid.countVoxelsOfStep(4)).toBe(1);
  });

  test('is 0 for a step that no voxel can carry', () => {
    const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
    grid.setVoxel(2, 2, 2, 5, 1);

    expect(grid.countVoxelsOfStep(0)).toBe(0);
    expect(grid.countVoxelsOfStep(-1)).toBe(0);
    expect(grid.countVoxelsOfStep(1.5)).toBe(0);
    expect(grid.countVoxelsOfStep(70_000)).toBe(0);
  });
});
