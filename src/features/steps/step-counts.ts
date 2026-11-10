/**
 * Voxel count of each build step of a grid.
 * Exposes `countVoxelsByStep`, used to refuse a new step after an empty one and to draw
 * the gauges of the timeline. Pure computation on the scene model.
 */
import { EMPTY_COLOR, type VoxelGrid } from '../scene';

/**
 * Counts the voxels of each build step.
 *
 * @param grid - Grid to read; it is not modified.
 * @param stepCount - Number of build steps of the scene, 1 to 65535.
 * @returns An array of `stepCount + 1` counts indexed by step number: `counts[n]` is the
 *   number of voxels of step n. Index 0 is always 0 (steps start at 1). Voxels whose step
 *   is above `stepCount` are not counted.
 * @remarks Reads every allocated chunk: a few milliseconds on a large scene. Call it
 *   when the grid changed (`revision` of the editing store), not on every render.
 */
export function countVoxelsByStep(grid: VoxelGrid, stepCount: number): number[] {
  const counts = new Array<number>(stepCount + 1).fill(0);
  const { chunkCounts } = grid;
  for (let cz = 0; cz < chunkCounts.z; cz += 1) {
    for (let cy = 0; cy < chunkCounts.y; cy += 1) {
      for (let cx = 0; cx < chunkCounts.x; cx += 1) {
        const chunk = grid.getChunk(cx, cy, cz);
        if (chunk === undefined) continue;
        const { colors, steps } = chunk;
        for (let index = 0; index < colors.length; index += 1) {
          if (colors[index] === EMPTY_COLOR) continue;
          const step = steps[index] ?? 0;
          if (step <= stepCount) counts[step] = (counts[step] ?? 0) + 1;
        }
      }
    }
  }
  return counts;
}
