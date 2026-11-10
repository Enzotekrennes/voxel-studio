/**
 * Conversions between palette colors and the "#RRGGBB" codes shown and typed in the
 * palette panel. Exposes `colorToHex` and `parseHexColor`. Palette storage itself is in
 * the scene model.
 */
import type { RgbaColor } from '../scene';

/** Alpha of colors typed by the user: palette colors are opaque. */
const OPAQUE = 255;

/** "#RRGGBB" or "RRGGBB", case-insensitive. */
const HEX_PATTERN = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Formats one channel (0 to 255) as two uppercase hex digits. */
function channelToHex(channel: number): string {
  return channel.toString(16).padStart(2, '0').toUpperCase();
}

/**
 * Formats a palette color as an uppercase "#RRGGBB" code; alpha is not shown.
 *
 * @param color - Color with integer channels from 0 to 255.
 * @returns The code, for example "#8F6A4B".
 */
export function colorToHex(color: RgbaColor): string {
  return `#${channelToHex(color.r)}${channelToHex(color.g)}${channelToHex(color.b)}`;
}

/**
 * Reads a color code typed by the user.
 *
 * @param text - "#RRGGBB" or "RRGGBB", any case, spaces around allowed.
 * @returns The opaque color, or `null` when the text is not such a code (three-digit
 *   codes and named colors are refused).
 */
export function parseHexColor(text: string): RgbaColor | null {
  const match = HEX_PATTERN.exec(text.trim());
  if (match === null) return null;
  const [, red = '', green = '', blue = ''] = match;
  return {
    r: Number.parseInt(red, 16),
    g: Number.parseInt(green, 16),
    b: Number.parseInt(blue, 16),
    a: OPAQUE,
  };
}
