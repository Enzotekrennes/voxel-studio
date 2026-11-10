/**
 * Unit tests of the keyboard camera: which key gives which move, and what each move does
 * to a camera and its target, limits included.
 */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';

import {
  applyCameraMove,
  matchCameraKey,
  type CameraKeyPress,
  type CameraLimits,
  type CameraMove,
} from './keyboard-camera';
import {
  KEYBOARD_ORBIT_STEP_DEGREES,
  KEYBOARD_PAN_STEP_FACTOR,
  KEYBOARD_ZOOM_STEP_FACTOR,
} from './render-config';

const LIMITS: CameraLimits = {
  minDistance: 2,
  maxDistance: 100,
  maxPolarAngle: MathUtils.degToRad(88),
};

/**
 * Builds a key press without modifier unless stated.
 *
 * @param key - Key name, as in `KeyboardEvent.key`.
 * @param modifiers - Modifiers held.
 * @returns The key press.
 */
function press(key: string, modifiers: Partial<CameraKeyPress> = {}): CameraKeyPress {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  };
}

/**
 * Creates a camera 20 voxels in front of a target at (10, 5, 10), 30° above it, looking
 * at it, then applies a move.
 *
 * @param move - Move to apply; none when omitted.
 * @returns The camera and the target after the move.
 */
function moved(move?: CameraMove): { camera: PerspectiveCamera; target: Vector3 } {
  const target = new Vector3(10, 5, 10);
  const camera = new PerspectiveCamera();
  const elevation = MathUtils.degToRad(30);
  camera.position.set(10, 5 + 20 * Math.sin(elevation), 10 + 20 * Math.cos(elevation));
  camera.lookAt(target);
  if (move !== undefined) applyCameraMove(camera, target, move, LIMITS);
  return { camera, target };
}

/**
 * Measures the elevation of a camera above the horizontal plane of its target.
 *
 * @param camera - Camera to measure.
 * @param target - Point it orbits around.
 * @returns The elevation, in degrees.
 */
function elevationDegrees(camera: PerspectiveCamera, target: Vector3): number {
  const offset = camera.position.clone().sub(target);
  return MathUtils.radToDeg(Math.asin(offset.y / offset.length()));
}

describe('keys', () => {
  test('arrows orbit, Shift + arrows pan', () => {
    expect(matchCameraKey(press('ArrowLeft'))).toEqual({
      kind: 'orbit',
      right: -1,
      up: 0,
    });
    expect(matchCameraKey(press('ArrowUp'))).toEqual({ kind: 'orbit', right: 0, up: 1 });
    expect(matchCameraKey(press('ArrowRight', { shiftKey: true }))).toEqual({
      kind: 'pan',
      right: 1,
      up: 0,
    });
    expect(matchCameraKey(press('ArrowDown', { shiftKey: true }))).toEqual({
      kind: 'pan',
      right: 0,
      up: -1,
    });
  });

  test('+ and − zoom, whatever the layout needs to type them', () => {
    expect(matchCameraKey(press('+', { shiftKey: true }))).toEqual({
      kind: 'zoom',
      direction: 'in',
    });
    expect(matchCameraKey(press('='))).toEqual({ kind: 'zoom', direction: 'in' });
    expect(matchCameraKey(press('-'))).toEqual({ kind: 'zoom', direction: 'out' });
  });

  test.each([
    ['a letter', press('a')],
    ['Ctrl + plus (browser zoom)', press('+', { ctrlKey: true })],
    ['Command + minus', press('-', { metaKey: true })],
    ['Alt + arrow (history navigation)', press('ArrowLeft', { altKey: true })],
    ['a name of Object.prototype', press('constructor')],
  ])('%s is not a camera key', (_, keyPress) => {
    expect(matchCameraKey(keyPress)).toBeNull();
  });
});

describe('orbit', () => {
  test('the right arrow turns the camera to the right of the model, at the same distance and height', () => {
    const { camera, target } = moved({ kind: 'orbit', right: 1, up: 0 });

    const offset = camera.position.clone().sub(target);
    expect(offset.length()).toBeCloseTo(20, 5);
    expect(elevationDegrees(camera, target)).toBeCloseTo(30, 5);
    expect(MathUtils.radToDeg(Math.atan2(offset.x, offset.z))).toBeCloseTo(
      KEYBOARD_ORBIT_STEP_DEGREES,
      5,
    );
    expect(target.toArray()).toEqual([10, 5, 10]);
  });

  test('the up arrow raises the camera by one step', () => {
    const { camera, target } = moved({ kind: 'orbit', right: 0, up: 1 });

    expect(elevationDegrees(camera, target)).toBeCloseTo(
      30 + KEYBOARD_ORBIT_STEP_DEGREES,
      5,
    );
  });

  test('the camera never goes below the table nor over the top', () => {
    const target = new Vector3(10, 5, 10);
    const camera = moved().camera;

    for (let count = 0; count < 20; count += 1) {
      applyCameraMove(camera, target, { kind: 'orbit', right: 0, up: -1 }, LIMITS);
    }
    expect(elevationDegrees(camera, target)).toBeCloseTo(2, 5);

    for (let count = 0; count < 40; count += 1) {
      applyCameraMove(camera, target, { kind: 'orbit', right: 0, up: 1 }, LIMITS);
    }
    expect(elevationDegrees(camera, target)).toBeGreaterThan(89);
    expect(elevationDegrees(camera, target)).toBeLessThan(90);
    // Still in front of the target: the camera did not flip to the other side.
    expect(camera.position.z).toBeGreaterThan(target.z);
  });
});

describe('zoom', () => {
  test('+ brings the camera closer and − moves it away, along the same direction', () => {
    const closer = moved({ kind: 'zoom', direction: 'in' });
    const farther = moved({ kind: 'zoom', direction: 'out' });

    expect(closer.camera.position.distanceTo(closer.target)).toBeCloseTo(
      20 / KEYBOARD_ZOOM_STEP_FACTOR,
      5,
    );
    expect(farther.camera.position.distanceTo(farther.target)).toBeCloseTo(
      20 * KEYBOARD_ZOOM_STEP_FACTOR,
      5,
    );
    expect(elevationDegrees(closer.camera, closer.target)).toBeCloseTo(30, 5);
  });

  test('the distance stays within the limits', () => {
    const { camera, target } = moved();

    for (let count = 0; count < 100; count += 1) {
      applyCameraMove(camera, target, { kind: 'zoom', direction: 'in' }, LIMITS);
    }
    expect(camera.position.distanceTo(target)).toBeCloseTo(LIMITS.minDistance, 5);

    for (let count = 0; count < 100; count += 1) {
      applyCameraMove(camera, target, { kind: 'zoom', direction: 'out' }, LIMITS);
    }
    expect(camera.position.distanceTo(target)).toBeCloseTo(LIMITS.maxDistance, 5);
  });
});

describe('pan', () => {
  test('Shift + right slides the camera and its target to the right of the screen', () => {
    const { camera, target } = moved({ kind: 'pan', right: 1, up: 0 });

    const slide = 20 * KEYBOARD_PAN_STEP_FACTOR;
    expect(target.x).toBeCloseTo(10 + slide, 5);
    expect(target.y).toBeCloseTo(5, 5);
    expect(target.z).toBeCloseTo(10, 5);
    expect(camera.position.x).toBeCloseTo(10 + slide, 5);
    expect(camera.position.distanceTo(target)).toBeCloseTo(20, 5);
  });

  test('Shift + up slides both upward on the screen, keeping the view direction', () => {
    const { camera, target } = moved({ kind: 'pan', right: 0, up: 1 });

    expect(target.y).toBeGreaterThan(5);
    expect(target.x).toBeCloseTo(10, 5);
    expect(camera.position.distanceTo(target)).toBeCloseTo(20, 5);
    expect(elevationDegrees(camera, target)).toBeCloseTo(30, 5);
  });
});
