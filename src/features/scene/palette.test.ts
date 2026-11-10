/**
 * Unit tests of the palette: default colors, reading and replacing a color, and
 * rejection of invalid indexes and channels.
 */
import { describe, expect, test } from 'vitest';

import { PALETTE_COLOR_COUNT, Palette, type RgbaColor } from './palette';
import { sceneErrorCode } from './test-support';

/**
 * Checks that a value is a storable color channel.
 *
 * @param value - Channel read from the palette.
 * @returns `true` for an integer from 0 to 255.
 */
function isChannel(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 255;
}

describe('default palette', () => {
  const palette = new Palette();

  test('offers 255 opaque colors, all different', () => {
    expect(PALETTE_COLOR_COUNT).toBe(255);
    const seen = new Set<string>();
    for (let index = 1; index <= PALETTE_COLOR_COUNT; index += 1) {
      const color = palette.getColor(index);
      expect([color.r, color.g, color.b].every(isChannel)).toBe(true);
      expect(color.a).toBe(255);
      seen.add(`${String(color.r)},${String(color.g)},${String(color.b)}`);
    }
    expect(seen.size).toBe(255);
  });

  test('starts with a gray ramp from white to black', () => {
    expect(palette.getColor(1)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
    expect(palette.getColor(15)).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    const middle = palette.getColor(8);
    expect(middle.r).toBe(middle.g);
    expect(middle.g).toBe(middle.b);
  });

  test('two new palettes hold the same colors', () => {
    const other = new Palette();
    for (const index of [1, 16, 100, 255]) {
      expect(other.getColor(index)).toEqual(palette.getColor(index));
    }
  });
});

describe('modifying a color', () => {
  test('replaces the color at this index only', () => {
    const palette = new Palette();
    const neighborBefore = palette.getColor(41);
    const color: RgbaColor = { r: 12, g: 200, b: 0, a: 128 };

    palette.setColor(42, color);

    expect(palette.getColor(42)).toEqual(color);
    expect(palette.getColor(41)).toEqual(neighborBefore);
  });

  test('does not affect another palette', () => {
    const palette = new Palette();
    const other = new Palette();
    const original = other.getColor(1);

    palette.setColor(1, { r: 1, g: 2, b: 3, a: 4 });

    expect(other.getColor(1)).toEqual(original);
  });

  test.each([0, 256, -1, 1.5, Number.NaN])('rejects the index %d', (index) => {
    const palette = new Palette();
    const color: RgbaColor = { r: 0, g: 0, b: 0, a: 255 };

    expect(sceneErrorCode(() => palette.getColor(index))).toBe('INVALID_COLOR_INDEX');
    expect(
      sceneErrorCode(() => {
        palette.setColor(index, color);
      }),
    ).toBe('INVALID_COLOR_INDEX');
  });

  test.each([
    { r: 256, g: 0, b: 0, a: 255 },
    { r: 0, g: -1, b: 0, a: 255 },
    { r: 0, g: 0, b: 10.5, a: 255 },
    { r: 0, g: 0, b: 0, a: Number.NaN },
  ])('rejects the color $r, $g, $b, $a and keeps the previous one', (color) => {
    const palette = new Palette();
    const before = palette.getColor(7);

    expect(
      sceneErrorCode(() => {
        palette.setColor(7, color);
      }),
    ).toBe('INVALID_COLOR');
    expect(palette.getColor(7)).toEqual(before);
  });
});
