/**
 * Unit tests of the fit of the shadow camera: the box it covers, seen through a Three.js
 * camera placed as the fit says, holds the whole grid and the ground its shadow reaches,
 * with the margin asked for and no more; and the window of that view the shadow map is
 * spent on, which zooms in on a model much smaller than its grid without ever cutting
 * the model or its shadow.
 */
import { MathUtils, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';

import type { Vec3 } from '../../scene';
import { KEY_LIGHT_AZIMUTH_DEGREES, KEY_LIGHT_ELEVATION_DEGREES } from '../render-config';

import type { ModelBounds } from './model-bounds';
import {
  fitShadowFrustum,
  zoomShadowWindow,
  type ShadowFrustum,
  type ShadowWindow,
} from './shadow-frustum';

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

describe('the window of the shadow map on the model shown', () => {
  const towardLight = keyLightDirection();
  const margin = 2;
  const options = { margin, mapSize: 2048, maxZoom: 64 };

  /**
   * Lists the points the window must hold for a model: the corners of its box and, on
   * the table, the end of the shadow of each of them.
   *
   * @param bounds - Box of the model.
   * @returns The sixteen points.
   */
  function modelPointsToCover(bounds: ModelBounds): Vector3[] {
    const points: Vector3[] = [];
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) {
          const reach = y / towardLight.y;
          points.push(
            new Vector3(x, y, z),
            new Vector3(x - towardLight.x * reach, 0, z - towardLight.z * reach),
          );
        }
      }
    }
    return points;
  }

  /**
   * Checks that a window holds a model and the ground its shadow reaches, with the
   * margin less the half texel the placement on whole texels may take.
   *
   * @param frustum - Fit of the shadow camera to the grid.
   * @param window - Window under test.
   * @param bounds - Box of the model.
   */
  function expectCovered(
    frustum: ShadowFrustum,
    window: ShadowWindow,
    bounds: ModelBounds,
  ): void {
    const slackX = (window.right - window.left) / options.mapSize / 2 + 1e-9;
    const slackY = (window.top - window.bottom) / options.mapSize / 2 + 1e-9;
    for (const point of inShadowCamera(frustum, modelPointsToCover(bounds))) {
      expect(point.x).toBeGreaterThanOrEqual(window.left + margin - slackX);
      expect(point.x).toBeLessThanOrEqual(window.right - margin + slackX);
      expect(point.y).toBeGreaterThanOrEqual(window.bottom + margin - slackY);
      expect(point.y).toBeLessThanOrEqual(window.top - margin + slackY);
      // The depth range is the one of the grid: nothing of the model leaves it.
      expect(-point.z).toBeGreaterThanOrEqual(margin - 1e-9);
      expect(-point.z).toBeLessThanOrEqual(frustum.far - margin + 1e-9);
    }
  }

  /** How many times narrower than the full view a window is. */
  function zoomOf(frustum: ShadowFrustum, window: ShadowWindow): number {
    return (2 * frustum.halfWidth) / (window.right - window.left);
  }

  test('without a model, the shadow map covers the whole view', () => {
    const frustum = fitShadowFrustum({ x: 64, y: 32, z: 64 }, towardLight, margin);

    expect(zoomShadowWindow(frustum, towardLight, null, options)).toEqual({
      left: -frustum.halfWidth,
      right: frustum.halfWidth,
      bottom: -frustum.halfHeight,
      top: frustum.halfHeight,
    });
  });

  test.each(SIZES)(
    'a model that fills a grid of $x × $y × $z keeps the whole view: no shadow is cut',
    (size) => {
      const frustum = fitShadowFrustum(size, towardLight, margin);
      const bounds = { min: { x: 0, y: 0, z: 0 }, max: size };
      const window = zoomShadowWindow(frustum, towardLight, bounds, options);

      expect(window).toEqual({
        left: -frustum.halfWidth,
        right: frustum.halfWidth,
        bottom: -frustum.halfHeight,
        top: frustum.halfHeight,
      });
      expectCovered(frustum, window, bounds);
    },
  );

  test('a model that takes more than half of the view is not zoomed in on: its shadow is drawn as before', () => {
    const frustum = fitShadowFrustum({ x: 16, y: 16, z: 16 }, towardLight, margin);
    // The hand-made scenes of the acceptance tests: 8 to 10 voxels wide on a 16 grid.
    for (const bounds of [
      { min: { x: 3, y: 0, z: 3 }, max: { x: 13, y: 10, z: 13 } },
      { min: { x: 4, y: 0, z: 4 }, max: { x: 12, y: 6, z: 12 } },
    ]) {
      expect(
        zoomOf(frustum, zoomShadowWindow(frustum, towardLight, bounds, options)),
      ).toBe(1);
    }
  });

  test('a small tower on a 256-voxel grid gets a window zoomed in on it, with many texels per voxel', () => {
    const frustum = fitShadowFrustum({ x: 256, y: 64, z: 256 }, towardLight, margin);
    const bounds = { min: { x: 120, y: 0, z: 120 }, max: { x: 126, y: 6, z: 126 } };
    const window = zoomShadowWindow(frustum, towardLight, bounds, options);

    expectCovered(frustum, window, bounds);
    expect(zoomOf(frustum, window)).toBe(16);
    expect((2 * frustum.halfHeight) / (window.top - window.bottom)).toBeCloseTo(16, 9);
    // Spread over the whole grid, the map gave about 5 texels to a voxel.
    const texelsPerVoxel = options.mapSize / (window.right - window.left);
    expect(options.mapSize / (2 * frustum.halfWidth)).toBeLessThan(6);
    expect(texelsPerVoxel).toBeGreaterThan(80);
  });

  test('wherever the model stands in the grid, and whatever its size, the window holds it and its shadow, stays in the view and lies on whole texels', () => {
    const size = { x: 256, y: 64, z: 256 };
    const frustum = fitShadowFrustum(size, towardLight, margin);
    const starts = [0, 1, 37, 120, 200];
    const lengths = [1, 6, 24, 100, 256];
    let zoomed = 0;
    for (const x of starts) {
      for (const z of starts) {
        for (const length of lengths) {
          for (const height of [1, 20, 64]) {
            for (const y of [0, 10]) {
              const bounds = {
                min: { x, y, z },
                max: {
                  x: Math.min(x + length, size.x),
                  y: Math.min(y + height, size.y),
                  z: Math.min(z + length, size.z),
                },
              };
              const window = zoomShadowWindow(frustum, towardLight, bounds, options);

              expectCovered(frustum, window, bounds);
              expect(window.left).toBeGreaterThanOrEqual(-frustum.halfWidth - 1e-9);
              expect(window.right).toBeLessThanOrEqual(frustum.halfWidth + 1e-9);
              expect(window.bottom).toBeGreaterThanOrEqual(-frustum.halfHeight - 1e-9);
              expect(window.top).toBeLessThanOrEqual(frustum.halfHeight + 1e-9);
              const zoom = zoomOf(frustum, window);
              expect(Math.log2(zoom)).toBeCloseTo(Math.round(Math.log2(zoom)), 9);
              expect(zoom).toBeLessThanOrEqual(options.maxZoom);
              const texel = (window.right - window.left) / options.mapSize;
              const steps = (window.left + frustum.halfWidth) / texel;
              expect(steps).toBeCloseTo(Math.round(steps), 6);
              if (zoom > 1) zoomed += 1;
            }
          }
        }
      }
    }
    expect(zoomed).toBeGreaterThan(100);
  });

  test('voxels added outside the box move the window with them, and widen it once they no longer fit', () => {
    const frustum = fitShadowFrustum({ x: 256, y: 64, z: 256 }, towardLight, margin);
    const tower = { min: { x: 120, y: 0, z: 120 }, max: { x: 126, y: 6, z: 126 } };
    const taller = { min: tower.min, max: { x: 126, y: 9, z: 126 } };
    const farther = { min: tower.min, max: { x: 200, y: 6, z: 126 } };
    const before = zoomShadowWindow(frustum, towardLight, tower, options);
    const grown = zoomShadowWindow(frustum, towardLight, taller, options);
    const spread = zoomShadowWindow(frustum, towardLight, farther, options);

    expectCovered(frustum, grown, taller);
    expectCovered(frustum, spread, farther);
    // Same zoom: the texels are the same, the window moved by a whole number of them.
    expect(zoomOf(frustum, grown)).toBe(zoomOf(frustum, before));
    const texel = (before.top - before.bottom) / options.mapSize;
    const moved = (grown.bottom - before.bottom) / texel;
    expect(moved).not.toBe(0);
    expect(moved).toBeCloseTo(Math.round(moved), 6);
    expect(zoomOf(frustum, spread)).toBeLessThan(zoomOf(frustum, before));
  });

  test('the zoom stops at the largest factor allowed', () => {
    const frustum = fitShadowFrustum({ x: 256, y: 256, z: 256 }, towardLight, margin);
    const voxel = { min: { x: 100, y: 0, z: 100 }, max: { x: 101, y: 1, z: 101 } };

    expect(zoomOf(frustum, zoomShadowWindow(frustum, towardLight, voxel, options))).toBe(
      64,
    );
    expect(
      zoomOf(
        frustum,
        zoomShadowWindow(frustum, towardLight, voxel, { ...options, maxZoom: 8 }),
      ),
    ).toBe(8);
    expect(
      zoomOf(
        frustum,
        zoomShadowWindow(frustum, towardLight, voxel, { ...options, maxZoom: 1 }),
      ),
    ).toBe(1);
  });
});
