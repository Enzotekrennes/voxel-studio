/**
 * Mirror symmetry of the editing tools as pure geometry: which axes are mirrored and
 * which cells are the mirror images of a cell. The mirror plane of an axis stands at the
 * center of the grid on that axis, so the image of a cell is always inside the grid.
 * Exposes the axis names, the `SymmetryAxes` setting, `symmetryImages`, `mirrorCell` and
 * `mirrorCells`. The setting itself lives in `editing-store.ts`; which tools mirror their
 * edits is decided in `tools.ts` and `box.ts`.
 */
import type { Vec3 } from '../scene';

/** Axes a mirror plane can be perpendicular to, in the order of the interface. */
export const SYMMETRY_AXES = ['x', 'y', 'z'] as const;

/** An axis of the grid: `x` and `z` are horizontal, `y` is the height. */
export type SymmetryAxis = (typeof SYMMETRY_AXES)[number];

/**
 * A set of axes, one flag each. As the symmetry setting: the axes whose mirror is on. As
 * a mirror image: the axes that image is flipped on.
 */
export type SymmetryAxes = Readonly<Record<SymmetryAxis, boolean>>;

/** No axis: symmetry off, or the image that is the original itself. */
export const NO_SYMMETRY: SymmetryAxes = Object.freeze({ x: false, y: false, z: false });

/**
 * Lists the mirror images a symmetry setting produces, as the axes each image is flipped
 * on: every combination of the active axes.
 *
 * @param symmetry - Axes whose mirror is on.
 * @returns 1, 2, 4 or 8 images for 0, 1, 2 or 3 active axes. The first one flips no axis:
 *   it is the original.
 */
export function symmetryImages(symmetry: SymmetryAxes): SymmetryAxes[] {
  let images: SymmetryAxes[] = [NO_SYMMETRY];
  for (const axis of SYMMETRY_AXES) {
    if (!symmetry[axis]) continue;
    images = images.flatMap((image) => [image, { ...image, [axis]: true }]);
  }
  return images;
}

/**
 * Mirrors a cell across the center planes of the given axes.
 *
 * @param size - Size of the grid in voxels.
 * @param cell - Cell to mirror; it may lie outside the grid, and so does its image then.
 * @param flipped - Axes to flip the cell on.
 * @returns The image: on a flipped axis, position `p` becomes `size − 1 − p`.
 */
export function mirrorCell(size: Vec3, cell: Vec3, flipped: SymmetryAxes): Vec3 {
  return {
    x: flipped.x ? size.x - 1 - cell.x : cell.x,
    y: flipped.y ? size.y - 1 - cell.y : cell.y,
    z: flipped.z ? size.z - 1 - cell.z : cell.z,
  };
}

/**
 * Lists a cell and its mirror images under a symmetry setting, each cell once.
 *
 * @param size - Size of the grid in voxels.
 * @param cell - Cell a tool targets.
 * @param symmetry - Axes whose mirror is on.
 * @returns The cell itself first, then its distinct images. A cell standing on a mirror
 *   plane (middle layer of an odd-sized axis) is its own image there and is not repeated.
 */
export function mirrorCells(size: Vec3, cell: Vec3, symmetry: SymmetryAxes): Vec3[] {
  const cells: Vec3[] = [];
  for (const image of symmetryImages(symmetry)) {
    const mirrored = mirrorCell(size, cell, image);
    const known = cells.some(
      (other) =>
        other.x === mirrored.x && other.y === mirrored.y && other.z === mirrored.z,
    );
    if (!known) cells.push(mirrored);
  }
  return cells;
}
