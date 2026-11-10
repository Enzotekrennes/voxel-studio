/**
 * Unit tests of the conversions between palette colors and hex codes.
 */
import { describe, expect, test } from 'vitest';

import { colorToHex, parseHexColor } from './palette-color';

describe('colorToHex', () => {
  test('writes two uppercase digits per channel and ignores alpha', () => {
    expect(colorToHex({ r: 143, g: 106, b: 75, a: 255 })).toBe('#8F6A4B');
    expect(colorToHex({ r: 0, g: 5, b: 255, a: 0 })).toBe('#0005FF');
  });
});

describe('parseHexColor', () => {
  test.each(['#8f6a4b', '8F6A4B', '  #8F6A4B '])(
    'reads %j as an opaque color',
    (text) => {
      expect(parseHexColor(text)).toEqual({ r: 143, g: 106, b: 75, a: 255 });
    },
  );

  test.each(['', '#fff', '#8F6A4', '#8F6A4BB', 'red', '#GG0000'])(
    'refuses %j',
    (text) => {
      expect(parseHexColor(text)).toBeNull();
    },
  );

  test('round-trips with colorToHex', () => {
    const color = { r: 18, g: 200, b: 99, a: 255 };
    expect(parseHexColor(colorToHex(color))).toEqual(color);
  });
});
