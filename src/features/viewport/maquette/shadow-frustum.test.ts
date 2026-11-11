/**
 * Unit tests of the fit of the shadow camera: the box it covers, seen through a Three.js
 * camera placed as the fit says, holds the whole grid and the ground its shadow reaches,
 * with the margin asked for and no more.
 */
import { MathUtils, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';

import type { Vec3 } from '../../scene';
import { KEY_LIGHT_AZIMUTH_DEGREES, KEY_LIGHT_ELEVATION_DEGREES } from '../render-config';

import { fitShadowFrustum, type ShadowFrustum } from './shadow-frustum';

/** Direction toward the key light of the stage, from its two angles. */
function keyLightDirection(): Vec3 {
  const azimuth = MathUtils.degToRad(KEY_LIGHT_AZIMUTH_DEGREES);
  const elevation = MathUtils.degToRad(KEY_LIGHT_ELEVATION_DEGREES);
  return {
    x: -Math.sin(azimuth) * Math.cos(elevation),
    y: Math.sin(elevation),
    z: Math.cos(azimuth) * Math.cos(elevation),
  };
}

/**
 * Lists the points the shadow camera must see: the corners of the grid and, on the
 * table, the end of the shadow of each top corner.
 *
 * @param size - Size of the grid.
 * @param towardLight - Unit vector toward the light.
 * @returns The twelve points.
 */
function pointsToCover(size: Vec3, towardLight: Vec3): Vector3[] {
  const points: Vector3[] = [];
  for (const x of [0, size.x]) {
    for (const z of [0, size.z]) {
      points.push(new Vector3(x, 0, z), new Vector3(x, size.y, z));
      const reach = size.y / towardLight.y;
      points.push(new Vector3(x - towardLight.x * reach, 0, z - towardLight.z * reach));
    }
  }
  return points;
}

/**
 * Expresses points in the frame of the shadow camera, as Three.js places it: looking
 * from the position of the light at its target, the y axis up.
 *
 * @param frustum - Fit under test.
 * @param points - Points in scene coordinates.
 * @returns The points in camera coordinates: x to the right, y up, the camera looking
 *   along −z.
 */
function inShadowCamera(frustum: ShadowFrustum, points: readonly Vector3[]): Vector3[] {
  const camera = new OrthographicCamera();
  camera.position.set(frustum.position.x, frustum.position.y, frustum.position.z);
  camera.lookAt(frustum.target.x, frustum.target.y, frustum.target.z);
  camera.updateMatrixWorld();
  return points.map((point) => point.clone().applyMatrix4(camera.matrixWorldInverse));
}

const SIZES: readonly Vec3[] = [
  { x: 32, y: 32, z: 32 },
  { x: 128, y: 64, z: 128 },
  { x: 256, y: 1, z: 3 },
  { x: 1, y: 256, z: 1 },
];

describe.each(SIZES)('a grid of $x × $y × $z', (size) => {
  const towardLight = keyLightDirection();
  const margin = 2;
  const frustum = fitShadowFrustum(size, towardLight, margin);
  const seen = inShadowCamera(frustum, pointsToCover(size, towardLight));

  test('the light stands on the side it was asked to shine from', () => {
    const direction = new Vector3(
      frustum.position.x - frustum.target.x,
      frustum.position.y - frustum.target.y,
      frustum.position.z - frustum.target.z,
    ).normalize();

    expect(direction.x).toBeCloseTo(towardLight.x, 10);
    expect(direction.y).toBeCloseTo(towardLight.y, 10);
    expect(direction.z).toBeCloseTo(towardLight.z, 10);
  });

  test('the grid and the ground its shadow reaches fit in the camera, margin included', () => {
    for (const point of seen) {
      expect(Math.abs(point.x)).toBeLessThanOrEqual(frustum.halfWidth - margin + 1e-9);
      expect(Math.abs(point.y)).toBeLessThanOrEqual(frustum.halfHeight - margin + 1e-9);
      // The camera looks along −z: depths run from the margin to far minus the margin.
      expect(-point.z).toBeGreaterThanOrEqual(margin - 1e-9);
      expect(-point.z).toBeLessThanOrEqual(frustum.far - margin + 1e-9);
    }
  });

  test('the camera is no larger than that: a point touches each side of the box', () => {
    const farthest = (pick: (point: Vector3) => number): number =>
      Math.max(...seen.map(pick));

    expect(farthest((point) => point.x)).toBeCloseTo(frustum.halfWidth - margin, 9);
    expect(farthest((point) => -point.x)).toBeCloseTo(frustum.halfWidth - margin, 9);
    expect(farthest((point) => point.y)).toBeCloseTo(frustum.halfHeight - margin, 9);
    expect(farthest((point) => -point.y)).toBeCloseTo(frustum.halfHeight - margin, 9);
    expect(farthest((point) => -point.z)).toBeCloseTo(frustum.far - margin, 9);
    expect(farthest((point) => point.z)).toBeCloseTo(-margin, 9);
  });
});

test('the margin widens the box on every side and moves the light back', () => {
  const size = { x: 32, y: 32, z: 32 };
  const towardLight = keyLightDirection();
  const tight = fitShadowFrustum(size, towardLight, 0);
  const loose = fitShadowFrustum(size, towardLight, 3);

  expect(loose.halfWidth).toBeCloseTo(tight.halfWidth + 3, 10);
  expect(loose.halfHeight).toBeCloseTo(tight.halfHeight + 3, 10);
  expect(loose.far).toBeCloseTo(tight.far + 6, 10);
  expect(loose.target.x).toBeCloseTo(tight.target.x, 10);
  expect(loose.target.y).toBeCloseTo(tight.target.y, 10);
  expect(loose.target.z).toBeCloseTo(tight.target.z, 10);
});

test('a lower light casts longer shadows, hence a wider box', () => {
  const size = { x: 16, y: 16, z: 16 };
  const high = fitShadowFrustum(size, { x: 0, y: Math.sin(1.2), z: Math.cos(1.2) }, 0);
  const low = fitShadowFrustum(size, { x: 0, y: Math.sin(0.3), z: Math.cos(0.3) }, 0);

  expect(low.far).toBeGreaterThan(high.far);
});

test.each([
  ['a light under the table', { x: 0.6, y: -0.8, z: 0 }],
  ['a light at the level of the table', { x: 1, y: 0, z: 0 }],
  ['a light straight overhead', { x: 0, y: 1, z: 0 }],
])('%s is refused', (_case, towardLight) => {
  expect(() => fitShadowFrustum({ x: 8, y: 8, z: 8 }, towardLight, 1)).toThrow(
    RangeError,
  );
  expect(() => fitShadowFrustum({ x: 8, y: 8, z: 8 }, towardLight, 1)).toThrow(
    /must point above the table and not straight up/,
  );
});
