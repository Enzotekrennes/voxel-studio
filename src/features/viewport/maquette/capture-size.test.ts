/**
 * Unit tests of the size of a captured image: the viewport times the scale, brought back
 * within the limits of the graphics card with its proportions kept, and the refusal of
 * meaningless requests.
 */
import { describe, expect, test } from 'vitest';

import { CAPTURE_MAX_PIXELS, CAPTURE_SCALES } from '../render-config';

import { computeCaptureSize, type CaptureLimits } from './capture-size';

/** Limits of a common desktop graphics card. */
const DESKTOP: CaptureLimits = { maxDimension: 16384, maxPixels: CAPTURE_MAX_PIXELS };

describe('within the limits', () => {
  test('scale 1 captures the viewport pixel for pixel', () => {
    expect(computeCaptureSize({ width: 928, height: 656 }, 1, DESKTOP)).toEqual({
      width: 928,
      height: 656,
    });
  });

  test('scale 2 doubles both dimensions', () => {
    expect(computeCaptureSize({ width: 928, height: 656 }, 2, DESKTOP)).toEqual({
      width: 1856,
      height: 1312,
    });
  });

  test('the scales offered are 1 and 2', () => {
    expect(CAPTURE_SCALES).toEqual([1, 2]);
  });

  test('a size that lands exactly on a limit is kept', () => {
    expect(
      computeCaptureSize({ width: 2048, height: 1024 }, 2, {
        maxDimension: 4096,
        maxPixels: 4096 * 2048,
      }),
    ).toEqual({ width: 4096, height: 2048 });
  });
});

describe('beyond the limits', () => {
  test('a dimension larger than the graphics card draws is reduced, proportions kept', () => {
    const size = computeCaptureSize({ width: 3000, height: 1500 }, 2, {
      maxDimension: 4096,
      maxPixels: Number.MAX_SAFE_INTEGER,
    });

    expect(size).toEqual({ width: 4096, height: 2048 });
  });

  test('the height can be the dimension that reaches the limit', () => {
    const size = computeCaptureSize({ width: 1000, height: 3000 }, 2, {
      maxDimension: 4096,
      maxPixels: Number.MAX_SAFE_INTEGER,
    });

    expect(size.height).toBe(4096);
    expect(size.width).toBe(1365);
  });

  test('an image with too many pixels is reduced to the budget, proportions kept', () => {
    // A 4K viewport at scale 2: 33 megapixels asked for, 16.7 allowed.
    const size = computeCaptureSize({ width: 3840, height: 2160 }, 2, DESKTOP);

    expect(size.width * size.height).toBeLessThanOrEqual(CAPTURE_MAX_PIXELS);
    expect(size.width * size.height).toBeGreaterThan(CAPTURE_MAX_PIXELS * 0.999);
    expect(size.width / size.height).toBeCloseTo(3840 / 2160, 2);
  });

  test('the strictest limit wins', () => {
    const size = computeCaptureSize({ width: 4000, height: 4000 }, 2, {
      maxDimension: 2048,
      maxPixels: 1024 * 1024,
    });

    expect(size).toEqual({ width: 1024, height: 1024 });
  });

  test('a dimension never falls under one pixel', () => {
    expect(
      computeCaptureSize({ width: 10000, height: 1 }, 1, {
        maxDimension: 100,
        maxPixels: 1000,
      }),
    ).toEqual({ width: 100, height: 1 });
  });
});

describe('invalid requests', () => {
  test.each([
    ['an empty viewport', { width: 0, height: 656 }, 1, DESKTOP],
    ['a negative height', { width: 928, height: -1 }, 1, DESKTOP],
    ['a scale of 0', { width: 928, height: 656 }, 0, DESKTOP],
    ['a scale that is not a number', { width: 928, height: 656 }, Number.NaN, DESKTOP],
    ['an infinite width', { width: Infinity, height: 656 }, 1, DESKTOP],
    [
      'a limit of 0 pixel',
      { width: 928, height: 656 },
      1,
      { maxDimension: 4096, maxPixels: 0 },
    ],
  ])('%s is refused', (_case, viewport, scale, limits) => {
    expect(() => computeCaptureSize(viewport, scale, limits)).toThrow(RangeError);
    expect(() => computeCaptureSize(viewport, scale, limits)).toThrow(
      /Invalid capture size request/,
    );
  });
});
