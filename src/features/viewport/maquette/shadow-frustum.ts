/**
 * Fit of the shadow camera of the key light to a scene: the smallest box, seen from the
 * light, that holds the whole grid and the ground its shadow can reach, so that the
 * shadow map spends its texels on the scene and nowhere else.
 * Exposes `fitShadowFrustum` and the `ShadowFrustum` it returns. Pure computation on
 * plain vectors; `stage.ts` applies the result to the light.
 */
import type { Vec3 } from '../../scene';

/** Where the key light stands and what its shadow camera covers. */
export interface ShadowFrustum {
  /** Position of the light, in scene units (1 unit = 1 voxel). */
  readonly position: Vec3;
  /**
   * Point the light looks at: the center of the covered volume. The direction from
   * `target` to `position` is the direction toward the light that was asked for.
   */
  readonly target: Vec3;
  /**
   * Half of the width of the orthographic shadow camera, along its horizontal axis (the
   * horizontal direction perpendicular to the light).
   */
  readonly halfWidth: number;
  /** Half of its height, along the axis perpendicular to the light and to the width. */
  readonly halfHeight: number;
  /**
   * Distance from the light to the far end of the covered volume. The volume starts at
   * the light itself (near distance 0).
   */
  readonly far: number;
}

/** Dot product of two vectors. */
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Sum of vectors, each scaled by a factor. */
function combine(...terms: readonly (readonly [Vec3, number])[]): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const [vector, factor] of terms) {
    x += vector.x * factor;
    y += vector.y * factor;
    z += vector.z * factor;
  }
  return { x, y, z };
}

/**
 * Fits the shadow camera of a directional light to the grid of a scene.
 *
 * The covered volume holds the eight corners of the grid and the points of the table
 * where the shadow of its top corners falls: every voxel that can cast a shadow, and
 * every point of the grid or of the table that can receive one, lies inside. The camera
 * axes are those Three.js gives a camera looking from `position` at `target` with the
 * y axis up, so the extents can be applied as they are.
 *
 * @param size - Size of the grid in voxels; the grid spans from the origin to `size`,
 *   with y as the height.
 * @param towardLight - Unit vector from the scene toward the light. Its y component
 *   must be above 0 (a light above the table) and below 1 (not straight overhead, for
 *   which the camera axes are undefined).
 * @param margin - Extra space kept around the volume on every side, in voxels; 0 or
 *   more.
 * @returns The position of the light and the extents of its shadow camera.
 * @throws RangeError when the light is at or below the table, or straight overhead.
 */
export function fitShadowFrustum(
  size: Vec3,
  towardLight: Vec3,
  margin: number,
): ShadowFrustum {
  const horizontal = Math.hypot(towardLight.x, towardLight.z);
  if (towardLight.y <= 0 || horizontal === 0) {
    throw new RangeError(
      `Cannot fit the shadow camera: the light direction (${String(towardLight.x)}, ${String(towardLight.y)}, ${String(towardLight.z)}) must point above the table and not straight up.`,
    );
  }
  // Axes of a camera that looks against `towardLight` with the y axis up.
  const right: Vec3 = {
    x: towardLight.z / horizontal,
    y: 0,
    z: -towardLight.x / horizontal,
  };
  const up: Vec3 = {
    x: towardLight.y * right.z,
    y: towardLight.z * right.x - towardLight.x * right.z,
    z: -towardLight.y * right.x,
  };

  const points: Vec3[] = [];
  for (const x of [0, size.x]) {
    for (const z of [0, size.z]) {
      points.push({ x, y: 0, z });
      const top: Vec3 = { x, y: size.y, z };
      // Where the light ray through the top corner reaches the table.
      points.push(top, combine([top, 1], [towardLight, -size.y / towardLight.y]));
    }
  }

  const bounds = [right, up, towardLight].map((axis) => {
    const coordinates = points.map((point) => dot(point, axis));
    return { min: Math.min(...coordinates), max: Math.max(...coordinates) };
  });
  const [across, along, depth] = bounds;
  if (across === undefined || along === undefined || depth === undefined) {
    throw new Error('The three axes of the shadow camera always give three bounds.');
  }

  const target = combine(
    [right, (across.min + across.max) / 2],
    [up, (along.min + along.max) / 2],
    [towardLight, (depth.min + depth.max) / 2],
  );
  const reach = depth.max - depth.min;
  return {
    position: combine([target, 1], [towardLight, reach / 2 + margin]),
    target,
    halfWidth: (across.max - across.min) / 2 + margin,
    halfHeight: (along.max - along.min) / 2 + margin,
    far: reach + 2 * margin,
  };
}
