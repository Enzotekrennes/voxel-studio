/**
 * Voxel count of each build step of a grid.
 * Exposes `countVoxelsByStep`, used to draw the gauges of the timeline. Pure computation
 * on the scene model. A single step is read from the grid itself (`countVoxelsOfStep`).
 */
import type { VoxelGrid } from '../scene';

/**
 * Counts the voxels of each build step.
 *
 * @param grid - Grid to read; it is not modified.
 * @param stepCount - Number of build steps of the scene, 1 to 65535.
 * @returns An array of `stepCount + 1` counts indexed by step number: `counts[n]` is the
 *   number of voxels of step n. Index 0 is always 0 (steps start at 1). Voxels whose step
 *   is above `stepCount` are not counted.
 * @remarks Reads the counts the grid keeps up to date on each write: the cost depends on
 *   `stepCount` only, not on the number of voxels.
 */
export function countVoxelsByStep(grid: VoxelGrid, stepCount: number): number[] {
  const counts = new Array<number>(stepCount + 1).fill(0);
  for (let step = 1; step <= stepCount; step += 1) {
    counts[step] = grid.countVoxelsOfStep(step);
  }
  return counts;
}
