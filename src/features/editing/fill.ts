/**
 * Fill tool as pure logic on the scene model: recolors the region of voxels of one color
 * that the pointed voxel belongs to.
 * Exposes `resolveFillEdits`. Pointer events are handled in `pointer-controller.ts`.
 * The fill is never mirrored by the symmetry setting: a region is defined by what is
 * connected to the clicked voxel, and its mirror image need not be a region of that
 * color; a symmetric model is refilled with one click on each side.
 */
import { EMPTY_COLOR, type Scene, type Vec3, type VoxelEdit } from '../scene';

import type { RayHit } from './ray';

/** Offsets to the six cells that share a face with a cell. Diagonals are not neighbors. */
const FACE_NEIGHBORS: readonly Vec3[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 },
];

/**
 * Computes the change the Fill tool makes for one ray hit, without writing anything:
 * the pointed voxel and every voxel of the same color connected to it through faces
 * take the active color and keep their step.
 *
 * The region is walked with an explicit queue, not by recursion, so its size is not
 * limited by the call stack. The walk allocates one byte per cell of the grid.
 *
 * @param scene - Scene being edited; only read.
 * @param activeColor - Color index the region takes, 1 to 255.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @returns One edit per voxel of the region, to turn into a single command with
 *   `createCommand`. Empty on the ground, when nothing was reached, and when the pointed
 *   voxel already has the active color.
 */
export function resolveFillEdits(
  scene: Scene,
  activeColor: number,
  hit: RayHit | null,
): VoxelEdit[] {
  if (hit?.kind !== 'voxel') return [];
  const { grid } = scene;
  const regionColor = grid.getColor(hit.voxel.x, hit.voxel.y, hit.voxel.z);
  if (regionColor === EMPTY_COLOR || regionColor === activeColor) return [];

  const { size } = grid;
  const queued = new Uint8Array(size.x * size.y * size.z);
  const slot = (x: number, y: number, z: number): number => x + size.x * (y + size.y * z);

  // The array is both the queue and the result: it grows while it is iterated.
  const region: Vec3[] = [hit.voxel];
  queued[slot(hit.voxel.x, hit.voxel.y, hit.voxel.z)] = 1;
  for (const cell of region) {
    for (const offset of FACE_NEIGHBORS) {
      const x = cell.x + offset.x;
      const y = cell.y + offset.y;
      const z = cell.z + offset.z;
      if (!grid.contains(x, y, z) || queued[slot(x, y, z)] === 1) continue;
      if (grid.getColor(x, y, z) !== regionColor) continue;
      queued[slot(x, y, z)] = 1;
      region.push({ x, y, z });
    }
  }

  return region.map(({ x, y, z }) => ({
    x,
    y,
    z,
    color: activeColor,
    step: grid.getStep(x, y, z),
  }));
}
