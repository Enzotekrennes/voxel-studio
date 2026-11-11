/**
 * Box tool as pure logic on the scene model: a drag between two corner cells creates a
 * solid, axis-aligned block of voxels.
 * Exposes `resolveBoxCorner` (which cell a pointer ray designates as a corner),
 * `planBox` (the block a pair of corners gives, clipped to the grid, with its mirror
 * images: what the preview shows), `resolveBoxEdits` (the voxels to create) and the
 * `MAX_BOX_VOXELS` bound. Pointer events are handled in `pointer-controller.ts`.
 *
 * How a drag gives three dimensions: each corner is the cell the Add tool would fill
 * under the pointer, picked against the voxels that exist when the drag starts (the box
 * writes nothing before the release) and against the ground. The block spans the two
 * corners on the three axes. Dragging over the ground gives a slab one voxel high;
 * releasing on top of, or against, existing voxels raises the far corner and gives the
 * block its height.
 */
import { EMPTY_COLOR, type Scene, type Vec3, type VoxelEdit } from '../scene';

import { castRay, type Point3, type RayTarget } from './ray';
import { NO_SYMMETRY, mirrorCell, symmetryImages, type SymmetryAxes } from './symmetry';

/**
 * Largest number of cells one box may cover, mirror images included (64³). A command
 * keeps one record per created voxel, and scenes are meant to stay fluid up to about
 * 200 000 voxels: a single gesture filling a 256³ grid would hold millions of records and
 * freeze the tab. A box above the bound creates nothing.
 */
export const MAX_BOX_VOXELS = 262_144;

/** An axis-aligned block of cells, corners included. */
export interface BoxRegion {
  /** Corner with the smallest position on each axis. */
  readonly min: Vec3;
  /** Corner with the largest position on each axis. */
  readonly max: Vec3;
}

/** The block a box gesture would create, as shown by the preview. */
export interface BoxPlan {
  /** Block between the two corners, limited to the part inside the grid. */
  readonly region: BoxRegion;
  /**
   * Mirror images of `region` under the symmetry setting, without `region` itself and
   * without repeats; empty when symmetry is off. Images may overlap each other.
   */
  readonly mirrors: readonly BoxRegion[];
  /** Number of cells of `region` on each axis, for the « 12 × 4 × 8 » display. */
  readonly size: Vec3;
  /**
   * Number of cells covered by `region` and its mirror images, overlaps counted once per
   * image: an upper bound of the voxels created.
   */
  readonly cellCount: number;
  /** Whether `cellCount` is above `MAX_BOX_VOXELS`, in which case nothing is created. */
  readonly exceedsLimit: boolean;
}

/**
 * Finds the cell a pointer ray designates as a corner of the box.
 *
 * @param target - Grid to pick in, as it is when the gesture starts; only read.
 * @param origin - Start of the ray, in scene units.
 * @param direction - Direction of the ray; any length.
 * @returns The cell against the face of the first voxel on the ray, or the ground cell
 *   under it (the cell the Add tool would fill; it can lie outside the grid when the face
 *   is on the border). When the ray misses the grid but points down, the cell of the
 *   ground plane it reaches outside the footprint of the grid, so that a drag can go past
 *   the edges. `null` when the ray reaches neither (pointing at the sky, for instance).
 */
export function resolveBoxCorner(
  target: RayTarget,
  origin: Point3,
  direction: Point3,
): Vec3 | null {
  const hit = castRay(target, origin, direction);
  if (hit !== null) return hit.adjacent;

  if (!(direction.y < 0) || !(origin.y > 0)) return null;
  const distance = -origin.y / direction.y;
  const x = Math.floor(origin.x + direction.x * distance);
  const z = Math.floor(origin.z + direction.z * distance);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  // Inside the footprint the ray cast is the authority: it found nothing to stand on.
  const insideFootprint = x >= 0 && x < target.size.x && z >= 0 && z < target.size.z;
  return insideFootprint ? null : { x, y: 0, z };
}

/**
 * Builds the block between two corner cells, limited to the grid.
 *
 * @param size - Size of the grid in voxels.
 * @param start - One corner; it may lie outside the grid.
 * @param end - Opposite corner, in any order relative to `start`.
 * @returns The part of the block inside the grid, or `null` when it is entirely outside.
 */
function clipBox(size: Vec3, start: Vec3, end: Vec3): BoxRegion | null {
  const min = {
    x: Math.max(Math.min(start.x, end.x), 0),
    y: Math.max(Math.min(start.y, end.y), 0),
    z: Math.max(Math.min(start.z, end.z), 0),
  };
  const max = {
    x: Math.min(Math.max(start.x, end.x), size.x - 1),
    y: Math.min(Math.max(start.y, end.y), size.y - 1),
    z: Math.min(Math.max(start.z, end.z), size.z - 1),
  };
  if (min.x > max.x || min.y > max.y || min.z > max.z) return null;
  return { min, max };
}

/** Tells whether two blocks cover the same cells. */
function sameRegion(a: BoxRegion, b: BoxRegion): boolean {
  return (
    a.min.x === b.min.x &&
    a.min.y === b.min.y &&
    a.min.z === b.min.z &&
    a.max.x === b.max.x &&
    a.max.y === b.max.y &&
    a.max.z === b.max.z
  );
}

/**
 * Computes the block a box gesture gives, without reading or writing voxels.
 *
 * @param gridSize - Size of the grid in voxels.
 * @param start - Corner designated when the gesture started.
 * @param end - Corner designated now; in any order relative to `start`.
 * @param symmetry - Axes whose mirror is on; none by default.
 * @returns The block clipped to the grid with its mirror images and its dimensions, or
 *   `null` when the block is entirely outside the grid.
 */
export function planBox(
  gridSize: Vec3,
  start: Vec3,
  end: Vec3,
  symmetry: SymmetryAxes = NO_SYMMETRY,
): BoxPlan | null {
  const region = clipBox(gridSize, start, end);
  if (region === null) return null;

  const regions = [region];
  for (const image of symmetryImages(symmetry)) {
    // Mirroring swaps the two corners on the flipped axes; `clipBox` orders them again.
    // The image of a block inside the grid is inside the grid, so nothing is clipped.
    const mirrored = clipBox(
      gridSize,
      mirrorCell(gridSize, region.min, image),
      mirrorCell(gridSize, region.max, image),
    );
    if (mirrored === null) continue;
    if (!regions.some((other) => sameRegion(other, mirrored))) regions.push(mirrored);
  }

  const size = {
    x: region.max.x - region.min.x + 1,
    y: region.max.y - region.min.y + 1,
    z: region.max.z - region.min.z + 1,
  };
  const cellCount = size.x * size.y * size.z * regions.length;
  return {
    region,
    mirrors: regions.slice(1),
    size,
    cellCount,
    exceedsLimit: cellCount > MAX_BOX_VOXELS,
  };
}

/**
 * Computes the voxels a box gesture creates, without writing anything: every empty cell
 * of the block between the two corners, and of its mirror images, takes the active color
 * and `scene.currentStep`. Cells already filled are left as they are, color and step:
 * the box adds matter, it never overwrites what was built in an earlier step.
 *
 * @param scene - Scene being edited; its grid and current step are read.
 * @param activeColor - Color index of the created voxels, 1 to 255.
 * @param start - Corner designated when the gesture started.
 * @param end - Corner designated at the release.
 * @param symmetry - Axes whose mirror is on; none by default.
 * @returns One edit per voxel to create, to turn into a single command with
 *   `createCommand` (a cell covered by two images may be listed twice, with the same
 *   content). Empty when the block is entirely outside the grid, holds no empty cell, or
 *   covers more than `MAX_BOX_VOXELS` cells.
 */
export function resolveBoxEdits(
  scene: Scene,
  activeColor: number,
  start: Vec3,
  end: Vec3,
  symmetry: SymmetryAxes = NO_SYMMETRY,
): VoxelEdit[] {
  const { grid } = scene;
  const plan = planBox(grid.size, start, end, symmetry);
  if (plan === null || plan.exceedsLimit) return [];

  const edits: VoxelEdit[] = [];
  for (const { min, max } of [plan.region, ...plan.mirrors]) {
    for (let z = min.z; z <= max.z; z += 1) {
      for (let y = min.y; y <= max.y; y += 1) {
        for (let x = min.x; x <= max.x; x += 1) {
          if (grid.getColor(x, y, z) !== EMPTY_COLOR) continue;
          edits.push({ x, y, z, color: activeColor, step: scene.currentStep });
        }
      }
    }
  }
  return edits;
}
