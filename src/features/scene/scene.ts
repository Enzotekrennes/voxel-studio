/**
 * Scene state: the voxel grid, its palette and the build-step counters.
 * Exposes the `Scene` type and `createScene`. Step rules (next step, replay, editing
 * lock) are not handled here; this file only holds the fields they rely on.
 */
import { FIRST_STEP, VoxelGrid, type Vec3 } from './grid';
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
