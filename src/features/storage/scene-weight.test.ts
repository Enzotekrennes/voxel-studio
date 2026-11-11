/**
 * Unit tests of the weight of a scene: the faces counted are those the chunk mesher of
 * the editing view produces (build steps and chunk borders included), a 256³
 * checkerboard is refused and a completely filled 256³ grid accepted, both within a
 * bounded time and without meshing, and the limit sits exactly where it is documented.
 */
import { expect, test } from 'vitest';

import { createScene, type Scene } from '../scene';
import { meshChunk } from '../viewport';

import {
  MAX_OPENABLE_FACE_COUNT,
  TOO_HEAVY_REASON,
  countShownFaces,
  isTooHeavyToOpen,
} from './scene-weight';
import { HEAVY_CHECKERBOARD_SIZE, createCheckerboardScene } from './test-support';

/** Edge of the largest scene, in voxels. */
const LARGEST_SIZE = 256;

/** Time given to tests that fill a 256³ grid voxel by voxel, in milliseconds. */
const LARGE_SCENE_TEST_TIMEOUT_MS = 60_000;

/**
 * Longest time the check of one scene may take, in milliseconds. The slowest case, a
 * completely filled 256³ grid read to its last cell, takes about a tenth of that on a
 * desktop machine; the margin is for a machine busy with other work.
 */
const CHECK_BUDGET_MS = 3000;

/** Number of faces the chunk mesher of the editing view produces for a whole scene. */
function meshedFaceCount(scene: Scene): number {
  const { chunkCounts } = scene.grid;
  let count = 0;
  for (let cz = 0; cz < chunkCounts.z; cz += 1) {
    for (let cy = 0; cy < chunkCounts.y; cy += 1) {
      for (let cx = 0; cx < chunkCounts.x; cx += 1) {
        count += meshChunk(scene.grid, scene.palette, { cx, cy, cz }).faceCount;
      }
    }
  }
  return count;
}

/** Runs a check and returns its result with the time it took, in milliseconds. */
function timed<Result>(check: () => Result): { result: Result; elapsedMs: number } {
  const start = performance.now();
  const result = check();
  return { result, elapsedMs: performance.now() - start };
}

test('an empty scene shows no face and a lone voxel shows six', () => {
  const scene = createScene({ x: 8, y: 8, z: 8 });
  expect(countShownFaces(scene.grid)).toBe(0);

  scene.grid.setVoxel(3, 3, 3, 1, 1);

  expect(countShownFaces(scene.grid)).toBe(6);
});

test('the face between two voxels of the same step is hidden on both sides', () => {
  const scene = createScene({ x: 8, y: 8, z: 8 });
  scene.grid.setVoxel(3, 3, 3, 1, 1);
  scene.grid.setVoxel(4, 3, 3, 1, 1);

  expect(countShownFaces(scene.grid)).toBe(10);
});

test('a voxel keeps its face toward a neighbor of a later step, as the mesher does', () => {
  const scene = createScene({ x: 8, y: 8, z: 8 });
  scene.grid.setVoxel(3, 3, 3, 1, 1);
  scene.grid.setVoxel(4, 3, 3, 1, 2);

  // The replay hides the step 2 voxel: the step 1 voxel must show its face then.
  expect(countShownFaces(scene.grid)).toBe(11);
  expect(countShownFaces(scene.grid)).toBe(meshedFaceCount(scene));
});

test('faces are counted across chunk borders and at the edges of the grid', () => {
  // 40 cells on x: the pair below straddles the border between two chunks.
  const scene = createScene({ x: 40, y: 8, z: 8 });
  scene.grid.setVoxel(31, 0, 0, 1, 1);
  scene.grid.setVoxel(32, 0, 0, 1, 1);
  scene.grid.setVoxel(39, 7, 7, 1, 1);

  expect(countShownFaces(scene.grid)).toBe(10 + 6);
});

test('the count is the number of faces the chunk mesher produces, on a random scene', () => {
  // Sizes that are not multiples of the chunk size, several chunks on each axis.
  const scene = createScene({ x: 70, y: 40, z: 33 });
  // Small deterministic generator: the scene is the same on every run.
  let state = 12345;
  const random = (): number => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state / 4_294_967_296;
  };
  for (let z = 0; z < 33; z += 1) {
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < 70; x += 1) {
        if (random() < 0.55)
          scene.grid.setVoxel(x, y, z, 1, 1 + Math.floor(random() * 4));
      }
    }
  }

  const counted = countShownFaces(scene.grid);

  expect(counted).toBeGreaterThan(0);
  expect(counted).toBe(meshedFaceCount(scene));
});

test(
  'a 256³ checkerboard is refused, in a bounded time and long before its 50 million faces',
  () => {
    const scene = createCheckerboardScene(LARGEST_SIZE);
    expect(scene.grid.voxelCount).toBe(LARGEST_SIZE ** 3 / 2);

    const { result, elapsedMs } = timed(() => isTooHeavyToOpen(scene.grid));

    expect(result).toBe(true);
    expect(elapsedMs).toBeLessThan(CHECK_BUDGET_MS);
    // The scan stopped at the chunk that passed the limit: it never counted them all.
    const counted = countShownFaces(scene.grid, MAX_OPENABLE_FACE_COUNT);
    expect(counted).toBeGreaterThan(MAX_OPENABLE_FACE_COUNT);
    expect(counted).toBeLessThan(MAX_OPENABLE_FACE_COUNT + 6 * 32 ** 3);
  },
  LARGE_SCENE_TEST_TIMEOUT_MS,
);

test(
  'a completely filled 256³ grid is accepted: only its outer faces are shown',
  () => {
    const scene = createScene({ x: LARGEST_SIZE, y: LARGEST_SIZE, z: LARGEST_SIZE });
    for (let z = 0; z < LARGEST_SIZE; z += 1) {
      for (let y = 0; y < LARGEST_SIZE; y += 1) {
        for (let x = 0; x < LARGEST_SIZE; x += 1) scene.grid.setVoxel(x, y, z, 1, 1);
      }
    }

    const { result, elapsedMs } = timed(() => isTooHeavyToOpen(scene.grid));

    expect(result).toBe(false);
    // The slowest check there is: every cell of the largest grid is read.
    expect(elapsedMs).toBeLessThan(CHECK_BUDGET_MS);
    expect(countShownFaces(scene.grid)).toBe(6 * LARGEST_SIZE ** 2);
  },
  LARGE_SCENE_TEST_TIMEOUT_MS,
);

test('a filled block whose steps alternate is refused: its inner faces are meshed', () => {
  // Every voxel of step 1 is surrounded by voxels of step 2, which hide none of its faces.
  const size = HEAVY_CHECKERBOARD_SIZE;
  const scene = createScene({ x: size, y: size, z: size });
  for (let z = 0; z < size; z += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        scene.grid.setVoxel(x, y, z, 1, 1 + ((x + y + z) % 2));
      }
    }
  }

  expect(isTooHeavyToOpen(scene.grid)).toBe(true);
});

test('the limit is 2 400 000 faces: 400 000 isolated voxels pass, one more does not', () => {
  const scene = createScene({ x: 128, y: 128, z: 128 });
  const isolatedAtLimit = MAX_OPENABLE_FACE_COUNT / 6;
  fill: for (let z = 0; z < 128; z += 1) {
    for (let y = 0; y < 128; y += 1) {
      for (let x = (y + z) % 2; x < 128; x += 2) {
        if (scene.grid.voxelCount === isolatedAtLimit) break fill;
        scene.grid.setVoxel(x, y, z, 1, 1);
      }
    }
  }
  expect(MAX_OPENABLE_FACE_COUNT).toBe(2_400_000);
  expect(countShownFaces(scene.grid)).toBe(MAX_OPENABLE_FACE_COUNT);
  expect(isTooHeavyToOpen(scene.grid)).toBe(false);

  // Far from the others, in the last layer: six more faces.
  scene.grid.setVoxel(127, 127, 127, 1, 1);

  expect(countShownFaces(scene.grid)).toBe(MAX_OPENABLE_FACE_COUNT + 6);
  expect(isTooHeavyToOpen(scene.grid)).toBe(true);
});

test('the count stops at the first chunk that passes the given limit', () => {
  const scene = createCheckerboardScene(64);

  // One 32³ chunk of checkerboard: 16 384 voxels of six faces.
  expect(countShownFaces(scene.grid, 1000)).toBe(6 * 16_384);
  expect(countShownFaces(scene.grid)).toBe(6 * 8 * 16_384);
});

test('the limit is worded in French for the messages', () => {
  expect(TOO_HEAVY_REASON).toBe('plus de 2,4 millions de faces visibles');
});
