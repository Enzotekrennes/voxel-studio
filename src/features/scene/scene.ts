/**
 * Scene state: the name of the scene, its voxel grid, its palette and the build-step
 * counters. Exposes the `Scene` type, `createScene`, the rules of the scene name
 * (`normalizeSceneName`) and the validation of the step counters
 * (`assertValidStepCounters`, `setSceneSteps`). Step rules (next step, replay, editing
 * lock) are not handled here: see the steps feature.
 */
import { SceneError } from './errors';
import { FIRST_STEP, MAX_STEP, VoxelGrid, type Vec3 } from './grid';
import { Palette } from './palette';

/**
 * Name of a scene created without one. Shown to the user and used for file names, hence
 * in French like the rest of the interface.
 */
export const DEFAULT_SCENE_NAME = 'Scène sans titre';

/**
 * Longest scene name, in characters. The name becomes a file name: 80 characters stay
 * well under the 255-byte limit of common file systems, extension and accents included.
 */
export const MAX_SCENE_NAME_LENGTH = 80;

/**
 * Unicode format characters (general category Cf): the bidirectional controls such as
 * U+202E, the zero-width space and joiners, the byte order mark U+FEFF, the soft hyphen.
 * They are invisible, and the bidirectional ones reorder the text that follows them: a
 * name stored as `photo`, U+202E, `gpj.exe` is displayed "photoexe.jpg", so a file name
 * can show another extension than the one it has.
 */
const FORMAT_CHARACTERS = /\p{Cf}/gu;

/**
 * Makes a typed name storable as a scene name: Unicode format characters and
 * surrounding spaces removed, cut to {@link MAX_SCENE_NAME_LENGTH} characters. The
 * single place where the rules of a scene name live: file names are built from its
 * result.
 *
 * @param name - Text typed by the user or read from a file.
 * @returns The cleaned name, or {@link DEFAULT_SCENE_NAME} when nothing is left.
 */
export function normalizeSceneName(name: string): string {
  const trimmed = name
    .replace(FORMAT_CHARACTERS, '')
    .trim()
    .slice(0, MAX_SCENE_NAME_LENGTH)
    .trim();
  return trimmed === '' ? DEFAULT_SCENE_NAME : trimmed;
}

/** Everything that describes the model being built. */
export interface Scene {
  /** Name shown in the top bar and used for the saved file; 1 to 80 characters. */
  name: string;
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
 * @param name - Name of the scene, normalized with {@link normalizeSceneName};
 *   "Scène sans titre" by default.
 * @returns The new scene.
 * @throws SceneError `INVALID_SIZE` when an axis is out of range or not an integer.
 */
export function createScene(size: Vec3, name: string = DEFAULT_SCENE_NAME): Scene {
  return {
    name: normalizeSceneName(name),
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
