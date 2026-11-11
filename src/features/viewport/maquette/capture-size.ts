/**
 * Size of a captured image: the pixels of the viewport multiplied by the scale the user
 * asked for, brought back within what the graphics card can draw.
 * Exposes `computeCaptureSize` and the types it works on. Pure computation; drawing and
 * encoding the image are done elsewhere.
 */
import type { CAPTURE_SCALES } from '../render-config';

/** A scale offered for the capture: 1 for the pixels of the viewport, 2 for twice as many per side. */
export type CaptureScale = (typeof CAPTURE_SCALES)[number];

/** Width and height of an image, in pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/** What bounds the size of a capture. */
export interface CaptureLimits {
  /** Largest width or height the graphics context can draw into, in pixels. */
  readonly maxDimension: number;
  /** Largest number of pixels of the image, to bound the graphics memory it takes. */
  readonly maxPixels: number;
}

/**
 * Computes the size of the image a capture produces.
 *
 * @param viewport - Size of the viewport in real pixels (its drawing buffer), each
 *   dimension at least 1.
 * @param scale - Factor applied to both dimensions, above 0; 1 captures the viewport
 *   pixel for pixel.
 * @param limits - Bounds of the graphics context; both at least 1.
 * @returns The scaled size, in whole pixels. When it exceeds a limit, both dimensions
 *   are reduced by the same ratio, so the image keeps the proportions of the viewport
 *   (to the pixel) and each dimension stays at least 1.
 * @throws RangeError when a dimension, the scale or a limit is not a positive finite
 *   number.
 */
export function computeCaptureSize(
  viewport: ImageSize,
  scale: number,
  limits: CaptureLimits,
): ImageSize {
  const values = [
    viewport.width,
    viewport.height,
    scale,
    limits.maxDimension,
    limits.maxPixels,
  ];
  if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new RangeError(
      `Invalid capture size request: viewport ${String(viewport.width)} × ${String(viewport.height)}, scale ${String(scale)}, limits ${String(limits.maxDimension)} px and ${String(limits.maxPixels)} pixels; all must be positive finite numbers.`,
    );
  }
  const width = viewport.width * scale;
  const height = viewport.height * scale;
  const reduction = Math.min(
    1,
    limits.maxDimension / width,
    limits.maxDimension / height,
    Math.sqrt(limits.maxPixels / (width * height)),
  );
  // Rounded down so that a reduced size never lands one pixel over a limit.
  return {
    width: Math.max(1, Math.floor(width * reduction)),
    height: Math.max(1, Math.floor(height * reduction)),
  };
}
