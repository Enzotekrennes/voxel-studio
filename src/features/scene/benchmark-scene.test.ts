/**
 * Unit tests of the benchmark scene: exact size, steps, determinism, and the layout the
 * performance run relies on (clearing, lamp post, bedrock region).
 */
import { expect, test } from 'vitest';

import {
  BENCHMARK_BEDROCK_COLOR,
  BENCHMARK_CLEARING,
  BENCHMARK_SCENE_SIZE,
  BENCHMARK_STEP_COUNT,
  BENCHMARK_VOXEL_COUNT,
  createBenchmarkScene,
} from './benchmark-scene';
import type { VoxelGrid } from './grid';

/** Writes every filled voxel as "x,y,z,color,step", sorted, to compare two grids. */
function fingerprint(grid: VoxelGrid): string[] {
  return [...grid.filledVoxels()]
    .map(
      ({ x, y, z, color, step }) =>
        `${String(x)},${String(y)},${String(z)},${String(color)},${String(step)}`,
    )
    .sort();
}

test('holds exactly 200 000 voxels on a 128 × 64 × 128 grid', () => {
  const scene = createBenchmarkScene();

  expect(scene.grid.voxelCount).toBe(BENCHMARK_VOXEL_COUNT);
  expect(BENCHMARK_VOXEL_COUNT).toBe(200_000);
  expect(scene.grid.size).toEqual(BENCHMARK_SCENE_SIZE);
});

test('has 20 steps, none empty, and is positioned on the last one', () => {
  const scene = createBenchmarkScene();
  const counts = new Array<number>(BENCHMARK_STEP_COUNT + 1).fill(0);
  for (const { step } of scene.grid.filledVoxels()) {
    counts[step] = (counts[step] ?? 0) + 1;
  }

  expect(scene.stepCount).toBe(BENCHMARK_STEP_COUNT);
  expect(scene.currentStep).toBe(BENCHMARK_STEP_COUNT);
  expect(counts).toHaveLength(BENCHMARK_STEP_COUNT + 1);
  expect(counts.slice(1).every((count) => count > 0)).toBe(true);
});

test('uses many colors', () => {
  const colors = new Set<number>();
  for (const { color } of createBenchmarkScene().grid.filledVoxels()) colors.add(color);

  expect(colors.size).toBeGreaterThanOrEqual(20);
});

test('is identical on every call', () => {
  expect(fingerprint(createBenchmarkScene().grid)).toEqual(
    fingerprint(createBenchmarkScene().grid),
  );
});

test('keeps a 64 × 16 × 64 clearing that holds only the lamp post', () => {
  const { grid } = createBenchmarkScene();
  const { min, max } = BENCHMARK_CLEARING;
  let filled = 0;
  for (let z = min.z; z <= max.z; z += 1) {
    for (let y = min.y; y <= max.y; y += 1) {
      for (let x = min.x; x <= max.x; x += 1) {
        if (grid.getColor(x, y, z) === 0) continue;
        filled += 1;
        expect({ x, z }).toEqual({ x: max.x, z: max.z });
      }
    }
  }

  expect([max.x - min.x + 1, max.y - min.y + 1, max.z - min.z + 1]).toEqual([64, 16, 64]);
  expect(filled).toBe(15);
  // The top cell of the lamp column is free: the far corner of a box dragged onto it.
  expect(grid.getColor(max.x, max.y, max.z)).toBe(0);
  // The clearing stands on the plaza.
  expect(grid.getColor(min.x, min.y - 1, min.z)).not.toBe(0);
});

test('has a bedrock band of one color under the whole grid', () => {
  const { grid } = createBenchmarkScene();
  let bedrock = 0;
  for (const { y, color } of grid.filledVoxels()) {
    if (color !== BENCHMARK_BEDROCK_COLOR) continue;
    bedrock += 1;
    expect(y).toBeLessThan(4);
  }

  expect(bedrock).toBeGreaterThan(60_000);
});
