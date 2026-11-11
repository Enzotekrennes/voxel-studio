/**
 * Conversion of palette colors, stored as 8-bit sRGB channels, to the linear values that
 * rendering and the glTF format expect. Exposes the `SRGB_TO_LINEAR` lookup table, shared
 * by every mesher so that the editing view and the exports agree on colors.
 */

/** Largest value of an 8-bit color channel. */
const CHANNEL_MAX = 255;

/**
 * Linear value, from 0 to 1, of each 8-bit sRGB channel value: `SRGB_TO_LINEAR[200]` is
 * the linear intensity of a channel that holds 200. Uses the piecewise sRGB transfer
 * function (IEC 61966-2-1).
 */
export const SRGB_TO_LINEAR: Float32Array = Float32Array.from(
  { length: CHANNEL_MAX + 1 },
  (_, value) => {
    const encoded = value / CHANNEL_MAX;
    return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
  },
);
