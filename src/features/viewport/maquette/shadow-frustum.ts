/**
 * Fit of the shadow camera of the key light to a scene: the smallest box, seen from the
 * light, that holds the whole grid and the ground its shadow can reach, then the part of
 * that view the shadow map is spent on, zoomed in on the model when the model is much
 * smaller than its grid, so that the texels go to the voxels and not to an empty table.
 * Exposes `fitShadowFrustum` and the `ShadowFrustum` it returns, `zoomShadowWindow` and
 * the `ShadowWindow` it returns. Pure computation on plain vectors; `stage.ts` applies
 * the results to the light.
 */
import type { Vec3 } from '../../scene';

import type { ModelBounds } from './model-bounds';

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

/**
 * Part of the view of the shadow camera that its shadow map covers: the edges of the
 * orthographic camera, in its own frame (distances from its axis, in scene units, along
 * its horizontal axis for `left` and `right`, along its vertical axis for `bottom` and
 * `top`).
 */
export interface ShadowWindow {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

/** What {@link zoomShadowWindow} is tuned with. */
export interface ShadowZoomOptions {
  /** Space kept around the model inside the window, in voxels; 0 or more. */
  readonly margin: number;
  /** Side of the shadow map, in texels: the window is placed on whole texels. */
  readonly mapSize: number;
  /** Largest zoom factor, a power of two; 1 never zooms. */
  readonly maxZoom: number;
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
 * Works out the horizontal and vertical axes of a camera that looks against a direction
 * toward the light, with the y axis up: the axes Three.js gives the shadow camera.
 *
 * @param towardLight - Unit vector from the scene toward the light.
 * @returns The two unit axes, in scene coordinates.
 * @throws RangeError when the light is at or below the table, or straight overhead.
 */
function shadowCameraAxes(towardLight: Vec3): { right: Vec3; up: Vec3 } {
  const horizontal = Math.hypot(towardLight.x, towardLight.z);
  if (towardLight.y <= 0 || horizontal === 0) {
    throw new RangeError(
      `Cannot fit the shadow camera: the light direction (${String(towardLight.x)}, ${String(towardLight.y)}, ${String(towardLight.z)}) must point above the table and not straight up.`,
    );
  }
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
  return { right, up };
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
  const { right, up } = shadowCameraAxes(towardLight);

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

/**
 * Places the zoomed window along one axis of the shadow camera: centered on the model,
 * moved to a whole number of texels from the edge of the full view, and kept inside
 * that view.
 *
 * @param low - Lowest coordinate of the model along the axis, in the frame of the camera.
 * @param high - Highest coordinate of the model along the axis.
 * @param halfExtent - Half of the full view along the axis.
 * @param zoom - Zoom factor, a power of two.
 * @param mapSize - Side of the shadow map, in texels.
 * @returns The lower and the upper edge of the window along the axis.
 */
function placeWindow(
  low: number,
  high: number,
  halfExtent: number,
  zoom: number,
  mapSize: number,
): readonly [number, number] {
  const extent = (2 * halfExtent) / zoom;
  const texel = extent / mapSize;
  const centered = (low + high) / 2 - extent / 2;
  const steps = Math.round((centered + halfExtent) / texel);
  const start = -halfExtent + Math.min(Math.max(steps, 0), mapSize * (zoom - 1)) * texel;
  return [start, start + extent];
}

/**
 * Chooses the part of the view of the shadow camera that the shadow map covers, for the
 * model shown: the whole view when the model fills more than half of it, a window zoomed
 * in on the model otherwise.
 *
 * The light does not move: only the edges of its orthographic camera do. The zoom is a
 * power of two (the largest that keeps the model and the margin in the window, on both
 * axes) and the window lies on the texels of the full view divided by that power. A
 * model that grows or shrinks therefore leaves the shadows of its other voxels drawn on
 * the same texels until it crosses the next power of two, and a model that fills its grid
 * is drawn exactly as the full view draws it. Each step of zoom halves the size of a
 * texel in the scene, and with it the width of the soft edge of the shadows, which is a
 * number of texels: the softness follows the size of the model instead of the size of an
 * empty grid.
 *
 * Seen from the light, every voxel of the model, and every point the shadow of the model
 * can reach, lies inside the outline of the box of the model: covering that outline
 * covers both. The depth range of the camera is left as it was.
 *
 * @param frustum - Fit of the shadow camera to the whole grid, from
 *   {@link fitShadowFrustum}, with the same `towardLight`.
 * @param towardLight - Unit vector from the scene toward the light.
 * @param bounds - Box of the voxels shown, inside the grid; `null` when there is none.
 * @param options - Margin, size of the shadow map and largest zoom.
 * @returns The edges of the shadow camera. Without a model: the whole view. The margin
 *   around the model may be short of half a texel, the price of lying on whole texels.
 * @throws RangeError when the light is at or below the table, or straight overhead.
 */
export function zoomShadowWindow(
  frustum: ShadowFrustum,
  towardLight: Vec3,
  bounds: ModelBounds | null,
  options: ShadowZoomOptions,
): ShadowWindow {
  const { halfWidth, halfHeight } = frustum;
  const whole = {
    left: -halfWidth,
    right: halfWidth,
    bottom: -halfHeight,
    top: halfHeight,
  };
  if (bounds === null) return whole;

  const { right, up } = shadowCameraAxes(towardLight);
  const across = { min: Infinity, max: -Infinity };
  const along = { min: Infinity, max: -Infinity };
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const fromCamera = combine([{ x, y, z }, 1], [frustum.position, -1]);
        const u = dot(fromCamera, right);
        const v = dot(fromCamera, up);
        across.min = Math.min(across.min, u);
        across.max = Math.max(across.max, u);
        along.min = Math.min(along.min, v);
        along.max = Math.max(along.max, v);
      }
    }
  }

  // How many times the model, margin included, fits in the full view, on its tighter axis.
  const fits = Math.min(
    (2 * halfWidth) / (across.max - across.min + 2 * options.margin),
    (2 * halfHeight) / (along.max - along.min + 2 * options.margin),
    options.maxZoom,
  );
  let zoom = 1;
  while (zoom * 2 <= fits) zoom *= 2;
  if (zoom === 1) return whole;

  const [left, rightEdge] = placeWindow(
    across.min,
    across.max,
    halfWidth,
    zoom,
    options.mapSize,
  );
  const [bottom, top] = placeWindow(
    along.min,
    along.max,
    halfHeight,
    zoom,
    options.mapSize,
  );
  return { left, right: rightEdge, bottom, top };
}
