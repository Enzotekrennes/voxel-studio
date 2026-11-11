/**
 * Unit tests of the sRGB to linear lookup table.
 */
import { expect, test } from 'vitest';

import { SRGB_TO_LINEAR } from './color-space';

test('has one entry per 8-bit channel value, from 0 to 1', () => {
  expect(SRGB_TO_LINEAR).toHaveLength(256);
  expect(SRGB_TO_LINEAR[0]).toBe(0);
  expect(SRGB_TO_LINEAR[255]).toBe(1);
});

test('follows the sRGB transfer function', () => {
  // Reference values of the standard: the linear segment, then the power curve.
  expect(SRGB_TO_LINEAR[10]).toBeCloseTo(10 / 255 / 12.92, 6);
  expect(SRGB_TO_LINEAR[128]).toBeCloseTo(0.21586, 4);
  expect(SRGB_TO_LINEAR[188]).toBeCloseTo(0.50289, 4);
});

test('never decreases', () => {
  for (let value = 1; value < SRGB_TO_LINEAR.length; value += 1) {
    expect(SRGB_TO_LINEAR[value]).toBeGreaterThan(SRGB_TO_LINEAR[value - 1] ?? 1);
  }
});
