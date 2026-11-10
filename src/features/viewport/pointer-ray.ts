/**
 * Conversion of a pointer position on the canvas into a ray of the 3D scene.
 * Exposes `pointerRay` and the `PointerRay` it returns. It needs a camera but no
 * renderer, so it runs in unit tests. What the ray reaches is not computed here: picking
 * is done on the voxel data by the editing feature.
 */
import { Vector3, type Camera } from 'three';

/** Real-valued triple in scene units (1 unit = 1 voxel). */
export interface ScenePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Ray going from the camera through a point of the canvas, in scene units. */
export interface PointerRay {
  /** Position of the camera. */
  readonly origin: ScenePoint;
  /** Unit direction of the ray, away from the camera. */
  readonly direction: ScenePoint;
}

/** Rectangle of the canvas on the page, as given by `getBoundingClientRect`. */
export interface CanvasBounds {
  /** Left edge, in CSS pixels from the left of the window. */
  readonly left: number;
  /** Top edge, in CSS pixels from the top of the window. */
  readonly top: number;
  /** Displayed width, in CSS pixels. */
  readonly width: number;
  /** Displayed height, in CSS pixels. */
  readonly height: number;
}

/**
 * Computes the ray that starts at the camera and passes through a pointer position.
 *
 * @param camera - Perspective camera of the view, with up-to-date matrices.
 * @param bounds - Rectangle of the canvas on the page.
 * @param clientX - Pointer position from the left of the window, in CSS pixels (the
 *   `clientX` of a pointer event).
 * @param clientY - Pointer position from the top of the window, in CSS pixels.
 * @returns The ray, or `null` when the canvas has no displayed size.
 */
export function pointerRay(
  camera: Camera,
  bounds: CanvasBounds,
  clientX: number,
  clientY: number,
): PointerRay | null {
  if (bounds.width <= 0 || bounds.height <= 0) return null;
  // Normalized device coordinates: −1 to 1 on both axes, y pointing up.
  const ndcX = ((clientX - bounds.left) / bounds.width) * 2 - 1;
  const ndcY = 1 - ((clientY - bounds.top) / bounds.height) * 2;

  const origin = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const direction = new Vector3(ndcX, ndcY, 0.5)
    .unproject(camera)
    .sub(origin)
    .normalize();
  return {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    direction: { x: direction.x, y: direction.y, z: direction.z },
  };
}
