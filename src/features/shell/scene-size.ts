/**
 * Checks the grid size typed in the "Nouvelle scène" dialog, one axis at a time, and
 * words the error shown under the field. Exposes `checkAxisSize` and the default size.
 * The allowed range comes from the scene model (`MIN_SCENE_SIZE`, `MAX_SCENE_SIZE`),
 * which enforces it again when the scene is created.
 */
import { MAX_SCENE_SIZE, MIN_SCENE_SIZE } from '../scene';

/** Size of each axis of a new scene, and of the scene opened on first launch. */
export const DEFAULT_SCENE_SIZE = 32;

/** Result of {@link checkAxisSize}: the size, or the message to show under the field. */
export type AxisSizeCheck =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: string };

/** Digits only: rejects signs, decimals and exponents ("1.5", "1e2", "-3"). */
const INTEGER_PATTERN = /^\d+$/;

/**
 * Checks one axis of the grid size.
 *
 * @param text - Text of the field, as typed.
 * @param unreadable - Whether the browser holds input it cannot read as a number (the
 *   field then reports an empty text).
 * @returns The size when it is an integer from 1 to 256, otherwise the error message in
 *   French: "Saisissez une taille." when empty, "Saisissez un nombre entier." when not an
 *   integer, "Entre 1 et 256." when out of range.
 */
export function checkAxisSize(text: string, unreadable = false): AxisSizeCheck {
  const trimmed = text.trim();
  if (unreadable) return { ok: false, error: 'Saisissez un nombre entier.' };
  if (trimmed === '') return { ok: false, error: 'Saisissez une taille.' };
  if (!INTEGER_PATTERN.test(trimmed)) {
    // A minus sign with digits is a number, just out of range.
    if (/^-\d+$/.test(trimmed)) return { ok: false, error: rangeMessage() };
    return { ok: false, error: 'Saisissez un nombre entier.' };
  }
  const value = Number.parseInt(trimmed, 10);
  if (value < MIN_SCENE_SIZE || value > MAX_SCENE_SIZE) {
    return { ok: false, error: rangeMessage() };
  }
  return { ok: true, value };
}

/** Message for a size outside the allowed range. */
function rangeMessage(): string {
  return `Entre ${String(MIN_SCENE_SIZE)} et ${String(MAX_SCENE_SIZE)}.`;
}
