/**
 * Public API of the scene model: voxel grid in chunks, palette, color conversion, scene
 * state, editing commands and undo/redo history. Other features import from here only.
 *
 * @module
 */
export { SRGB_TO_LINEAR } from './color-space';
export { SceneError, type SceneErrorCode } from './errors';
export {
  CHUNK_SIZE,
  EMPTY_COLOR,
  EMPTY_VOXEL,
  FIRST_STEP,
  MAX_COLOR_INDEX,
  MAX_SCENE_SIZE,
  MAX_STEP,
  MIN_SCENE_SIZE,
  VoxelGrid,
  chunkLocalIndex,
  type Chunk,
  type ChunkCoord,
  type FilledVoxel,
  type Vec3,
  type Voxel,
} from './grid';
export { PALETTE_COLOR_COUNT, Palette, type RgbaColor } from './palette';
export {
  DEFAULT_SCENE_NAME,
  MAX_SCENE_NAME_LENGTH,
  assertValidStepCounters,
  createScene,
  normalizeSceneName,
  setSceneSteps,
  type Scene,
} from './scene';
export {
  CommandHistory,
  MAX_HISTORY_CHANGES,
  MAX_HISTORY_DEPTH,
  applyCommand,
  commandFromChanges,
  createCommand,
  revertCommand,
  type Command,
  type VoxelChange,
  type VoxelEdit,
} from './commands';
