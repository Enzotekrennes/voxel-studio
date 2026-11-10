/**
 * Ray picking on the voxel data: walks a ray through the grid cell by cell (DDA, after
 * Amanatides and Woo) and reports the first filled voxel it meets with the face it enters
 * by, or the ground cell it reaches when it meets none.
 * Exposes `castRay` and its types. Pure computation: no Three.js, no DOM. Turning a
 * pointer position into a ray is done by the viewport; deciding what a hit means for a
 * tool is done in `tools.ts`.
 */
import { EMPTY_COLOR, type Vec3 } from '../scene';

/** Real-valued triple in scene units (1 unit = 1 voxel): a point or a direction. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * What a ray is cast against: the part of `VoxelGrid` the traversal reads. A `VoxelGrid`
 * is a valid target; so is any view of one (see `ToolStroke`).
 */
export interface RayTarget {
  /** Size of the grid in voxels on each axis. */
  readonly size: Vec3;
  /**
   * Reads the color index of a cell.
   *
   * @param x - Integer position on the x axis, inside the grid.
   * @param y - Integer position on the y axis, inside the grid.
   * @param z - Integer position on the z axis, inside the grid.
   * @returns 0 when the cell is empty, any other value when it is filled.
   */
  getColor(x: number, y: number, z: number): number;
}

/** The ray met a filled voxel. */
export interface VoxelHit {
  readonly kind: 'voxel';
  /** Position of the voxel that was hit. */
  readonly voxel: Vec3;
  /** Outward unit normal of the face the ray entered by: one axis is 1 or −1. */
  readonly normal: Vec3;
  /**
   * Cell that touches the hit face from outside (`voxel` + `normal`): where a voxel
   * stacked on that face goes. It can lie outside the grid when the face is on the border.
   */
  readonly adjacent: Vec3;
}

/** The ray met no voxel and reached the ground of the grid (the plane y = 0). */
export interface GroundHit {
  readonly kind: 'ground';
  /** Normal of the ground: always (0, 1, 0). */
  readonly normal: Vec3;
  /** Bottom-layer cell standing on the point reached: where a voxel laid there goes. */
  readonly adjacent: Vec3;
}

/** Result of a ray cast that reached something. */
export type RayHit = VoxelHit | GroundHit;

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];

const GROUND_NORMAL: Vec3 = Object.freeze({ x: 0, y: 1, z: 0 });

/** Entry and exit distances of a ray through the box of the grid, along the ray. */
interface BoxCrossing {
  /** Distance at which the ray enters the box; negative when the origin is inside. */
  readonly enter: number;
  /** Distance at which the ray leaves the box. */
  readonly exit: number;
  /** Axis of the face the ray enters by; `null` when the origin is already inside. */
  readonly enterAxis: Axis | null;
}

/**
 * Intersects a ray with the box of the grid (slab method).
 *
 * @param size - Size of the grid; the box spans from the origin to `size`.
 * @param origin - Start of the ray.
 * @param direction - Direction of the ray, not null.
 * @returns The crossing, or `null` when the ray misses the box or the box lies behind it.
 */
function crossBox(size: Vec3, origin: Point3, direction: Point3): BoxCrossing | null {
  let enter = -Infinity;
  let exit = Infinity;
  let enterAxis: Axis | null = null;
  for (const axis of AXES) {
    const start = origin[axis];
    const slope = direction[axis];
    if (slope === 0) {
      // Parallel to this pair of faces: the ray stays inside the slab or never enters it.
      if (start < 0 || start > size[axis]) return null;
      continue;
    }
    const first = (0 - start) / slope;
    const second = (size[axis] - start) / slope;
    const near = Math.min(first, second);
    const far = Math.max(first, second);
    if (near > enter) {
      enter = near;
      enterAxis = axis;
    }
    exit = Math.min(exit, far);
  }
  if (enter > exit || exit < 0) return null;
  return { enter, exit, enterAxis: enter > 0 ? enterAxis : null };
}

/**
 * Casts a ray through a voxel grid and reports what it reaches first.
 *
 * The ray is walked from cell to cell, so the cost depends on the number of cells
 * crossed (at most the sum of the three grid sizes), not on the number of voxels.
 *
 * @param target - Grid to pick in; it is only read.
 * @param origin - Start of the ray, in scene units. It may lie outside the grid.
 * @param direction - Direction of the ray; any length, it need not be normalized. A
 *   component can be 0 (ray parallel to an axis).
 * @returns The first filled voxel on the ray with the face it is entered by; otherwise
 *   the ground cell, when the ray leaves the grid through its bottom face (y = 0) inside
 *   the footprint; otherwise `null`. Also `null` when the ray misses the grid, points
 *   away from it, has a null or non-finite direction, or starts inside a filled voxel
 *   (no face is entered).
 */
export function castRay(
  target: RayTarget,
  origin: Point3,
  direction: Point3,
): RayHit | null {
  const { size } = target;
  const finite = AXES.every(
    (axis) => Number.isFinite(origin[axis]) && Number.isFinite(direction[axis]),
  );
  if (!finite || AXES.every((axis) => direction[axis] === 0)) return null;

  const crossing = crossBox(size, origin, direction);
  if (crossing === null) return null;
  const start = Math.max(crossing.enter, 0);

  const cell = { x: 0, y: 0, z: 0 };
  const stride = { x: 0, y: 0, z: 0 };
  // Distance along the ray to the next cell boundary on each axis, and between two
  // boundaries of that axis.
  const nextBoundary = { x: Infinity, y: Infinity, z: Infinity };
  const boundarySpacing = { x: Infinity, y: Infinity, z: Infinity };
  for (const axis of AXES) {
    const slope = direction[axis];
    const lastCell = size[axis] - 1;
    if (axis === crossing.enterAxis) {
      // Rounding must not put the entry point one cell off the face it lies on.
      cell[axis] = slope > 0 ? 0 : lastCell;
    } else {
      const position = Math.floor(origin[axis] + slope * start);
      cell[axis] = Math.min(Math.max(position, 0), lastCell);
    }
    if (slope === 0) continue;
    stride[axis] = slope > 0 ? 1 : -1;
    const boundary = cell[axis] + (slope > 0 ? 1 : 0);
    nextBoundary[axis] = (boundary - origin[axis]) / slope;
    boundarySpacing[axis] = Math.abs(1 / slope);
  }

  let enteredBy = crossing.enterAxis;
  for (;;) {
    if (target.getColor(cell.x, cell.y, cell.z) !== EMPTY_COLOR) {
      if (enteredBy === null) return null;
      const normal = { x: 0, y: 0, z: 0 };
      normal[enteredBy] = -stride[enteredBy];
      return {
        kind: 'voxel',
        voxel: { ...cell },
        normal,
        adjacent: { x: cell.x + normal.x, y: cell.y + normal.y, z: cell.z + normal.z },
      };
    }

    let axis: Axis = 'x';
    if (nextBoundary.y < nextBoundary[axis]) axis = 'y';
    if (nextBoundary.z < nextBoundary[axis]) axis = 'z';

    const next = cell[axis] + stride[axis];
    if (next < 0 || next >= size[axis]) {
      // Leaving downward through the bottom face means the ray lands on the ground.
      if (axis === 'y' && stride.y < 0) {
        return { kind: 'ground', normal: GROUND_NORMAL, adjacent: { ...cell } };
      }
      return null;
    }
    cell[axis] = next;
    nextBoundary[axis] += boundarySpacing[axis];
    enteredBy = axis;
  }
}
