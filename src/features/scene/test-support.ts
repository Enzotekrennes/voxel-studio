/**
 * Helper shared by the unit tests of the scene model. Not part of the public API.
 */
import { SceneError, type SceneErrorCode } from './errors';

/**
 * Runs an action expected to be refused by the scene model and reports why.
 *
 * @param action - Operation under test.
 * @returns The code of the `SceneError` thrown, or `undefined` when nothing was thrown.
 * @throws Any error that is not a `SceneError`, so that an unrelated failure is not
 *   mistaken for a refusal.
 */
export function sceneErrorCode(action: () => unknown): SceneErrorCode | undefined {
  try {
    action();
  } catch (error) {
    if (error instanceof SceneError) return error.code;
    throw error;
  }
  return undefined;
}
