/**
 * Keyboard control of the orbit camera, for when the viewport has the focus: arrows
 * orbit, Shift + arrows pan, + and − zoom.
 * Exposes `matchCameraKey` (which camera move a key press is) and `applyCameraMove`
 * (moves a camera around its target). Pure computation on a camera and a target point:
 * no renderer and no event listener here, `viewport-engine.ts` wires them. Mouse control
 * is handled by the orbit controls of the engine.
 */
import { MathUtils, Spherical, Vector3, type Camera } from 'three';

import {
  KEYBOARD_ORBIT_STEP_DEGREES,
  KEYBOARD_PAN_STEP_FACTOR,
  KEYBOARD_ZOOM_STEP_FACTOR,
} from './render-config';

/**
 * Smallest angle kept between the camera and the vertical, in radians: exactly above the
 * target, the horizontal direction of the camera would be undefined.
 */
const MIN_POLAR_ANGLE = 0.01;

/** A camera move triggered from the keyboard. */
export type CameraMove =
  /** Turns the camera around its target; each field is −1, 0 or 1 step. */
  | { readonly kind: 'orbit'; readonly right: number; readonly up: number }
  /** Slides the camera and its target sideways; each field is −1, 0 or 1 step. */
  | { readonly kind: 'pan'; readonly right: number; readonly up: number }
  /** Moves the camera toward its target (`in`) or away from it (`out`). */
  | { readonly kind: 'zoom'; readonly direction: 'in' | 'out' };

/** The part of a keyboard event that identifies a camera move. */
export interface CameraKeyPress {
  /** Character or key name, as in `KeyboardEvent.key`. */
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** Limits the keyboard moves must respect; the same as the mouse. */
export interface CameraLimits {
  /** Closest distance between the camera and its target, in voxels. */
  readonly minDistance: number;
  /** Farthest distance between the camera and its target, in voxels. */
  readonly maxDistance: number;
  /** Largest angle between the camera and the vertical, in radians. */
  readonly maxPolarAngle: number;
}

/** Direction of each arrow key, as steps to the right and upward. */
const ARROW_DIRECTIONS: Readonly<Record<string, { right: number; up: number }>> = {
  ArrowLeft: { right: -1, up: 0 },
  ArrowRight: { right: 1, up: 0 },
  ArrowUp: { right: 0, up: 1 },
  ArrowDown: { right: 0, up: -1 },
};

/**
 * Identifies the camera move of a key press.
 *
 * @param press - Key and modifiers pressed.
 * @returns Orbit for an arrow key; pan for Shift + an arrow key; zoom in for `+` (or `=`,
 *   the same key without Shift on many layouts) and zoom out for `-`, with or without
 *   Shift since some layouts need it to type them; `null` for anything else, and for any
 *   key pressed with Ctrl, Command or Alt (browser zoom, history navigation).
 */
export function matchCameraKey(press: CameraKeyPress): CameraMove | null {
  if (press.ctrlKey || press.metaKey || press.altKey) return null;
  if (press.key === '+' || press.key === '=') return { kind: 'zoom', direction: 'in' };
  if (press.key === '-') return { kind: 'zoom', direction: 'out' };

  // Object.hasOwn: a key named like an Object.prototype member must not match.
  const arrow = Object.hasOwn(ARROW_DIRECTIONS, press.key)
    ? ARROW_DIRECTIONS[press.key]
    : undefined;
  if (arrow === undefined) return null;
  return { kind: press.shiftKey ? 'pan' : 'orbit', ...arrow };
}

/**
 * Applies one keyboard move to a camera that looks at a target point.
 *
 * - Orbit: the camera turns around the target by `KEYBOARD_ORBIT_STEP_DEGREES`, toward
 *   the side of the arrow (right arrow: the camera goes to the right of the model), and
 *   never passes over the top or below `maxPolarAngle`.
 * - Pan: the camera and the target slide together along the screen axes, by a fraction
 *   of their distance so that the move looks the same at any zoom level.
 * - Zoom: the distance to the target is divided or multiplied by
 *   `KEYBOARD_ZOOM_STEP_FACTOR`, within the distance limits.
 *
 * @param camera - Camera to move; its position is written.
 * @param target - Point the camera orbits around; written by a pan.
 * @param move - Move to apply.
 * @param limits - Distance and angle limits to respect.
 * @remarks Only positions are written: the caller makes the camera look at the target
 *   again (the orbit controls do it in `update`).
 */
export function applyCameraMove(
  camera: Camera,
  target: Vector3,
  move: CameraMove,
  limits: CameraLimits,
): void {
  const offset = new Vector3().subVectors(camera.position, target);

  if (move.kind === 'pan') {
    const distance = offset.length() * KEYBOARD_PAN_STEP_FACTOR;
    camera.updateMatrixWorld();
    // Columns 0 and 1 of the camera matrix are its right and up axes in the scene.
    const slide = new Vector3()
      .setFromMatrixColumn(camera.matrixWorld, 0)
      .multiplyScalar(move.right * distance)
      .addScaledVector(
        new Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
        move.up * distance,
      );
    camera.position.add(slide);
    target.add(slide);
    return;
  }

  const spherical = new Spherical().setFromVector3(offset);
  if (move.kind === 'orbit') {
    const step = MathUtils.degToRad(KEYBOARD_ORBIT_STEP_DEGREES);
    spherical.theta += move.right * step;
    // The polar angle is measured from the vertical: going up reduces it.
    spherical.phi = MathUtils.clamp(
      spherical.phi - move.up * step,
      MIN_POLAR_ANGLE,
      limits.maxPolarAngle,
    );
  } else {
    const factor =
      move.direction === 'in' ? 1 / KEYBOARD_ZOOM_STEP_FACTOR : KEYBOARD_ZOOM_STEP_FACTOR;
    spherical.radius = MathUtils.clamp(
      spherical.radius * factor,
      limits.minDistance,
      limits.maxDistance,
    );
  }
  camera.position.copy(target).add(offset.setFromSpherical(spherical));
}
