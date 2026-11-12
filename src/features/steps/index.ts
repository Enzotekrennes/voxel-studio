/**
 * Public API of the steps feature: the steps store (current step, step count, replay
 * position and playback), the controller that applies it to a viewport and runs the
 * replay clock, the "next step" shortcut and the voxel count per step. Other features
 * import from here only.
 *
 * @module
 */
export { countVoxelsByStep } from './step-counts';
export {
  attachStepsShortcuts,
  matchStepsShortcut,
  type StepsShortcut,
} from './shortcuts';
export { attachStepsController, type StepsViewport } from './steps-controller';
export {
  EDIT_LOCK_EARLIER_STEP,
  EDIT_LOCK_PLAYBACK,
  PLAYBACK_SPEEDS,
  STEP_PLAYBACK_INTERVAL_MS,
  createStepsStore,
  stepsStore,
  useStepsStore,
  type NextStepRefusal,
  type NextStepResult,
  type PlaybackSpeed,
  type StepsState,
} from './steps-store';
