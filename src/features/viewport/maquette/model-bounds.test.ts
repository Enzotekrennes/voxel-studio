/**
 * Unit tests of the bounds of the model shown: the box of each build step of a chunk,
 * read from the mesh the chunk mesher produces, and the box of the voxels shown at a
 * step threshold, voxels buried under later steps included.
 */
import { describe, expect, test } from 'vitest';

import { Palette, VoxelGrid, type Vec3 } from '../../scene';
import { meshChunk } from '../chunk-mesher';

import { boundsByStep, boundsUpToStep, type StepBounds } from './model-bounds';

/** A voxel to lay in a test grid. */
interface TestVoxel extends Vec3 {
  readonly step: number;
}

/**
 * Meshes every chunk of a grid holding the given voxels and reads the boxes of its
 * steps, as the viewport engine does.
 *
 * @param size - Size of the grid.
 * @param voxels - Voxels to lay, all of the same color.
 * @returns The boxes by step of each chunk that shows a face.
 */
function chunkBounds(size: Vec3, voxels: readonly TestVoxel[]): StepBounds[][] {
  const grid = new VoxelGrid(size);
  for (const { x, y, z, step } of voxels) grid.setVoxel(x, y, z, 1, step);
  const palette = new Palette();
  const chunks: StepBounds[][] = [];
  for (let cz = 0; cz < grid.chunkCounts.z; cz += 1) {
    for (let cy = 0; cy < grid.chunkCounts.y; cy += 1) {
      for (let cx = 0; cx < grid.chunkCounts.x; cx += 1) {
        const data = meshChunk(grid, palette, { cx, cy, cz });
        if (data.faceCount > 0) chunks.push(boundsByStep(data.positions, data.steps));
      }
    }
  }
  return chunks;
}

describe('boundsByStep', () => {
  test('a mesh without vertex has no box', () => {
    expect(boundsByStep(new Float32Array(0), new Float32Array(0))).toEqual([]);
  });

  test('gives one box per step, each around the voxels of that step', () => {
    const [chunk] = chunkBounds({ x: 16, y: 16, z: 16 }, [
      { x: 2, y: 0, z: 3, step: 1 },
      { x: 5, y: 0, z: 3, step: 1 },
      { x: 9, y: 4, z: 9, step: 2 },
    ]);
    const byStep = [...(chunk ?? [])].sort((a, b) => a.step - b.step);

    expect(byStep).toEqual([
      { step: 1, bounds: { min: { x: 2, y: 0, z: 3 }, max: { x: 6, y: 1, z: 4 } } },
      { step: 2, bounds: { min: { x: 9, y: 4, z: 9 }, max: { x: 10, y: 5, z: 10 } } },
    ]);
  });
});

describe('boundsUpToStep', () => {
  test('no chunk, or no voxel up to the threshold, gives no box', () => {
    expect(boundsUpToStep([], 5)).toBeNull();
    const chunks = chunkBounds({ x: 8, y: 8, z: 8 }, [{ x: 1, y: 0, z: 1, step: 3 }]);
    expect(boundsUpToStep(chunks, 2)).toBeNull();
    expect(boundsUpToStep(chunks, 0)).toBeNull();
  });

  test('joins the steps up to the threshold and leaves the later ones out', () => {
    const chunks = chunkBounds({ x: 16, y: 16, z: 16 }, [
      { x: 2, y: 0, z: 3, step: 1 },
      { x: 9, y: 4, z: 9, step: 2 },
      { x: 15, y: 15, z: 15, step: 3 },
    ]);

    expect(boundsUpToStep(chunks, 1)).toEqual({
      min: { x: 2, y: 0, z: 3 },
      max: { x: 3, y: 1, z: 4 },
    });
    expect(boundsUpToStep(chunks, 2)).toEqual({
      min: { x: 2, y: 0, z: 3 },
      max: { x: 10, y: 5, z: 10 },
    });
    expect(boundsUpToStep(chunks, Infinity)).toEqual({
      min: { x: 2, y: 0, z: 3 },
      max: { x: 16, y: 16, z: 16 },
    });
  });

  test('spans the chunks of a model larger than one chunk', () => {
    const chunks = chunkBounds({ x: 96, y: 8, z: 40 }, [
      { x: 1, y: 0, z: 2, step: 1 },
      { x: 70, y: 3, z: 35, step: 1 },
    ]);

    expect(chunks.length).toBe(2);
    expect(boundsUpToStep(chunks, 1)).toEqual({
      min: { x: 1, y: 0, z: 2 },
      max: { x: 71, y: 4, z: 36 },
    });
  });

  test('a block of an early step buried under a later one keeps its box at the early threshold', () => {
    // A 3 × 3 × 3 block of step 1, wrapped in a shell of step 2 on every side.
    const voxels: TestVoxel[] = [];
    for (let x = 2; x < 7; x += 1) {
      for (let y = 0; y < 5; y += 1) {
        for (let z = 2; z < 7; z += 1) {
          const inner = x > 2 && x < 6 && y > 0 && y < 4 && z > 2 && z < 6;
          voxels.push({ x, y, z, step: inner ? 1 : 2 });
        }
      }
    }
    const chunks = chunkBounds({ x: 16, y: 16, z: 16 }, voxels);

    expect(boundsUpToStep(chunks, 1)).toEqual({
      min: { x: 3, y: 1, z: 3 },
      max: { x: 6, y: 4, z: 6 },
    });
    expect(boundsUpToStep(chunks, 2)).toEqual({
      min: { x: 2, y: 0, z: 2 },
      max: { x: 7, y: 5, z: 7 },
    });
  });
});
