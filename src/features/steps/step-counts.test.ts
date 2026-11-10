/**
 * Unit tests of the voxel count per build step.
 */
import { expect, test } from 'vitest';

import { VoxelGrid } from '../scene';

import { countVoxelsByStep } from './step-counts';

test('an empty grid counts no voxel in any step', () => {
  const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });

  expect(countVoxelsByStep(grid, 3)).toEqual([0, 0, 0, 0]);
});

test('voxels are counted by step, across chunks, empty steps included', () => {
  const grid = new VoxelGrid({ x: 64, y: 8, z: 8 });
  grid.setVoxel(0, 0, 0, 1, 1);
  grid.setVoxel(1, 0, 0, 2, 1);
  grid.setVoxel(40, 0, 0, 3, 1);
  grid.setVoxel(41, 0, 0, 3, 4);

  expect(countVoxelsByStep(grid, 4)).toEqual([0, 3, 0, 0, 1]);
});

test('a removed voxel is no longer counted', () => {
  const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
  grid.setVoxel(0, 0, 0, 1, 2);
  grid.setVoxel(0, 0, 0, 0, 0);

  expect(countVoxelsByStep(grid, 2)).toEqual([0, 0, 0]);
});

test('voxels of a step above the step count are left out', () => {
  const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
  grid.setVoxel(0, 0, 0, 1, 1);
  grid.setVoxel(1, 0, 0, 1, 9);

  expect(countVoxelsByStep(grid, 2)).toEqual([0, 1, 0]);
});
