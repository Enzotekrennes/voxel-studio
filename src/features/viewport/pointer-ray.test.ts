/**
 * Unit tests of the pointer-to-ray conversion: the center of the canvas looks along the
 * camera axis, the canvas offset on the page is taken into account, and the edges of the
 * canvas match the field of view.
 */
import { MathUtils, PerspectiveCamera } from 'three';
import { expect, test } from 'vitest';

import { pointerRay } from './pointer-ray';

const BOUNDS = { left: 100, top: 50, width: 800, height: 400 };

/**
 * Creates a camera placed at (10, 20, 30) that looks straight down the −z axis, with a
 * 90° vertical field of view on a 2:1 canvas.
 *
 * @returns The camera, matrices updated.
 */
function createCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(90, BOUNDS.width / BOUNDS.height, 0.5, 1000);
  camera.position.set(10, 20, 30);
  camera.updateMatrixWorld();
  return camera;
}

test('the center of the canvas gives a ray from the camera along its viewing axis', () => {
  const ray = pointerRay(createCamera(), BOUNDS, 500, 250);

  expect(ray?.origin).toEqual({ x: 10, y: 20, z: 30 });
  expect(ray?.direction.x).toBeCloseTo(0);
  expect(ray?.direction.y).toBeCloseTo(0);
  expect(ray?.direction.z).toBeCloseTo(-1);
});

test('the top edge of the canvas looks up by half the vertical field of view', () => {
  const ray = pointerRay(createCamera(), BOUNDS, 500, 50);

  const half = MathUtils.degToRad(45);
  expect(ray?.direction.x).toBeCloseTo(0);
  expect(ray?.direction.y).toBeCloseTo(Math.sin(half));
  expect(ray?.direction.z).toBeCloseTo(-Math.cos(half));
});

test('the right edge of the canvas looks right, wider than up on a wide canvas', () => {
  const ray = pointerRay(createCamera(), BOUNDS, 900, 250);

  // Horizontal half-angle of a 90° vertical field of view at 2:1 is atan(2).
  const half = Math.atan(2);
  expect(ray?.direction.x).toBeCloseTo(Math.sin(half));
  expect(ray?.direction.y).toBeCloseTo(0);
  expect(ray?.direction.z).toBeCloseTo(-Math.cos(half));
});

test('a rotated camera rotates the ray with it', () => {
  const camera = createCamera();
  camera.lookAt(10, 0, 30);
  camera.updateMatrixWorld();

  const ray = pointerRay(camera, BOUNDS, 500, 250);

  expect(ray?.direction.x).toBeCloseTo(0);
  expect(ray?.direction.y).toBeCloseTo(-1);
  expect(ray?.direction.z).toBeCloseTo(0);
});

test('a canvas without displayed size gives no ray', () => {
  expect(pointerRay(createCamera(), { ...BOUNDS, width: 0 }, 500, 250)).toBeNull();
});
