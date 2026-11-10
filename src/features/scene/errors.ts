/**
 * Typed error of the scene model. Every rejected operation on the grid, the palette or
 * the scene state throws a `SceneError` whose `code` tells the caller what was refused,
 * so the interface can show a matching message without parsing the text.
 */

/** Reason why the scene model refused an operation. */
export type SceneErrorCode =
  | 'INVALID_SIZE'
  | 'OUT_OF_BOUNDS'
  | 'INVALID_COLOR_INDEX'
  | 'INVALID_STEP'
  | 'INVALID_COLOR';

/** Error thrown by the scene model when an input breaks one of its rules. */
export class SceneError extends Error {
  /** Machine-readable reason, stable across message rewording. */
  readonly code: SceneErrorCode;

  /**
   * Builds the error.
   *
   * @param code - Reason of the refusal.
   * @param message - Technical message: what failed, on which value, and the valid range.
   */
  constructor(code: SceneErrorCode, message: string) {
    super(message);
    this.name = 'SceneError';
    this.code = code;
  }
}
