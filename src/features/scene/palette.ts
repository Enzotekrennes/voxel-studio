/**
 * Color palette of a scene: 255 usable RGBA colors addressed by the color index stored
 * in each voxel (1 to 255; index 0 means "empty" and has no color).
 * Exposes the `Palette` class, which starts with the default palette, and its color type.
 */
import { SceneError } from './errors';
import { MAX_COLOR_INDEX } from './grid';

/** Number of usable colors: indexes 1 to 255, as in the `.vox` format. */
export const PALETTE_COLOR_COUNT = MAX_COLOR_INDEX;

/** A color with straight (non-premultiplied) alpha; each channel is an integer 0 to 255. */
export interface RgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

const CHANNELS_PER_COLOR = 4;
const CHANNEL_MAX = 255;

// Layout of the default palette: one row of grays, then one row of shades per hue, so
// that 15 + 16 * 15 fills the 255 slots exactly.
const DEFAULT_SHADE_COUNT = 15;
const DEFAULT_HUE_COUNT = 16;
// Saturation and lightness range of the hue rows: vivid enough to tell hues apart, and
// short of pure white and black, which the gray row already provides.
const DEFAULT_SATURATION = 0.75;
const DEFAULT_LIGHTEST = 0.88;
const DEFAULT_DARKEST = 0.18;

/**
 * Converts an HSL color to 8-bit RGB channels.
 *
 * @param hue - Hue in degrees, 0 to 360.
 * @param saturation - Saturation, 0 to 1.
 * @param lightness - Lightness, 0 to 1.
 * @returns The opaque color, channels rounded to integers.
 */
function hslToRgba(hue: number, saturation: number, lightness: number): RgbaColor {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12;
    const value = lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * CHANNEL_MAX);
  };
  return { r: channel(0), g: channel(8), b: channel(4), a: CHANNEL_MAX };
}

/**
 * Builds the colors of the default palette: 15 grays from white to black, then 16 hues
 * with 15 shades each, from light to dark.
 *
 * @returns The 255 colors, in index order (first element is color index 1).
 */
function defaultColors(): RgbaColor[] {
  const colors: RgbaColor[] = [];
  for (let shade = 0; shade < DEFAULT_SHADE_COUNT; shade += 1) {
    colors.push(hslToRgba(0, 0, 1 - shade / (DEFAULT_SHADE_COUNT - 1)));
  }
  for (let hue = 0; hue < DEFAULT_HUE_COUNT; hue += 1) {
    for (let shade = 0; shade < DEFAULT_SHADE_COUNT; shade += 1) {
      const lightness =
        DEFAULT_LIGHTEST -
        ((DEFAULT_LIGHTEST - DEFAULT_DARKEST) * shade) / (DEFAULT_SHADE_COUNT - 1);
      colors.push(
        hslToRgba((hue * 360) / DEFAULT_HUE_COUNT, DEFAULT_SATURATION, lightness),
      );
    }
  }
  return colors;
}

/** Throws `INVALID_COLOR_INDEX` unless the index designates one of the 255 colors. */
function assertUsableIndex(index: number): void {
  if (!Number.isInteger(index) || index < 1 || index > PALETTE_COLOR_COUNT) {
    throw new SceneError(
      'INVALID_COLOR_INDEX',
      `Invalid palette index ${String(index)}: expected an integer from 1 to ${String(PALETTE_COLOR_COUNT)}.`,
    );
  }
}

/** The 255 colors a scene can use. Every slot always holds a color. */
export class Palette {
  // Slot 0 is allocated but unused so that a color index addresses its channels directly.
  private readonly channels = new Uint8Array(
    (PALETTE_COLOR_COUNT + 1) * CHANNELS_PER_COLOR,
  );

  /** Creates a palette filled with the default colors (grays, then 16 hue ramps). */
  constructor() {
    defaultColors().forEach((color, position) => {
      this.setColor(position + 1, color);
    });
  }

  /**
   * Reads a color of the palette.
   *
   * @param index - Color index, an integer from 1 to 255.
   * @returns The color stored at this index.
   * @throws SceneError `INVALID_COLOR_INDEX` when the index is 0, out of range or not an
   *   integer.
   */
  getColor(index: number): RgbaColor {
    assertUsableIndex(index);
    const offset = index * CHANNELS_PER_COLOR;
    return {
      r: this.channels[offset] ?? 0,
      g: this.channels[offset + 1] ?? 0,
      b: this.channels[offset + 2] ?? 0,
      a: this.channels[offset + 3] ?? 0,
    };
  }

  /**
   * Replaces a color of the palette. Voxels that use this index take the new color.
   *
   * @param index - Color index, an integer from 1 to 255.
   * @param color - New color; each channel is an integer from 0 to 255.
   * @throws SceneError `INVALID_COLOR_INDEX` when the index is not usable, `INVALID_COLOR`
   *   when a channel is out of range or not an integer. The palette is left unchanged.
   */
  setColor(index: number, color: RgbaColor): void {
    assertUsableIndex(index);
    const values = [color.r, color.g, color.b, color.a];
    for (const value of values) {
      if (!Number.isInteger(value) || value < 0 || value > CHANNEL_MAX) {
        throw new SceneError(
          'INVALID_COLOR',
          `Invalid color channel ${String(value)}: expected an integer from 0 to ${String(CHANNEL_MAX)}.`,
        );
      }
    }
    this.channels.set(values, index * CHANNELS_PER_COLOR);
  }
}
