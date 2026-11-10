/**
 * Scene state: the voxel grid, its palette and the build-step counters.
 * Exposes the `Scene` type, `createScene`, and the validation of the step counters
 * (`assertValidStepCounters`, `setSceneSteps`). Step rules (next step, replay, editing
 * lock) are not handled here: see the steps feature.
 */
import { SceneError } from './errors';
import { FIRST_STEP, MAX_STEP, VoxelGrid, type Vec3 } from './grid';
import { Palette } from './palette';

/** Everything that describes the model being built. */
export interface Scene {
  /** Voxels of the scene; `grid.size` is the scene size. */
  readonly grid: VoxelGrid;
  /** Colors the voxels refer to by index. */
  readonly palette: Palette;
  /** Step given to the voxels placed now, from 1 to `stepCount`. */
  currentStep: number;
  /** Number of build steps of the scene, at least 1. */
  stepCount: number;
}

/**
 * Creates an empty scene with the default palette, positioned on its first and only step.
 *
 * @param size - Scene size in voxels; each axis is an integer from 1 to 256.
 * @returns The new scene.
 * @throws SceneError `INVALID_SIZE` when an axis is out of range or not an integer.
 */
export function createScene(size: Vec3): Scene {
  return {
    grid: new VoxelGrid(size),
    palette: new Palette(),
    currentStep: FIRST_STEP,
    stepCount: 1,
  };
}

/**
 * Checks that a pair of step counters is storable: both are integers and
 * 1 ≤ `currentStep` ≤ `stepCount` ≤ 65535 (a step is stored on 2 bytes per voxel).
 *
 * @param currentStep - Step given to the voxels placed now.
 * @param stepCount - Number of build steps of the scene.
 * @throws SceneError `INVALID_STEP` when a counter is not an integer or out of range.
 */
export function assertValidStepCounters(currentStep: number, stepCount: number): void {
  const valid =
    Number.isInteger(currentStep) &&
    Number.isInteger(stepCount) &&
    currentStep >= FIRST_STEP &&
    currentStep <= stepCount &&
    stepCount <= MAX_STEP;
  if (valid) return;
  throw new SceneError(
    'INVALID_STEP',
    `Invalid step counters (current step ${String(currentStep)}, step count ${String(stepCount)}): expected integers with ${String(FIRST_STEP)} <= current step <= step count <= ${String(MAX_STEP)}.`,
  );
}

/**
 * Changes the step counters of a scene after validating them together. Use it instead of
 * writing the two fields, so that a scene never holds an invalid pair.
 *
 * @param scene - Scene to update.
 * @param currentStep - Step given to the voxels placed from now on, 1 to `stepCount`.
 * @param stepCount - Number of build steps of the scene, 1 to 65535.
 * @throws SceneError `INVALID_STEP` when the pair is not valid; the scene is unchanged.
 * @remarks Voxels already placed keep their step; the grid is not read.
 */
export function setSceneSteps(
  scene: Scene,
  currentStep: number,
  stepCount: number,
): void {
  assertValidStepCounters(currentStep, stepCount);
  scene.currentStep = currentStep;
  scene.stepCount = stepCount;
}
