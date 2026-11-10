/**
 * Public API of the editing feature: ray picking on the voxel data, the Add, Remove and
 * Paint tools, the editing store (session, active tool and color, undo/redo), the pointer
 * controller that drives a viewport and the keyboard shortcuts. Other features import
 * from here only.
 */
export {
  DEFAULT_ACTIVE_COLOR,
  DEFAULT_TOOL,
  createEditingStore,
  editingStore,
  useEditingStore,
  type EditingSession,
  type EditingState,
} from './editing-store';
export { attachEditingController, type EditingViewport } from './pointer-controller';
export {
  castRay,
  type GroundHit,
  type Point3,
  type RayHit,
  type RayTarget,
  type VoxelHit,
} from './ray';
export {
  attachEditingShortcuts,
  matchEditingShortcut,
  type EditingShortcut,
  type KeyPress,
} from './shortcuts';
export {
  TOOL_IDS,
  ToolStroke,
  resolveToolCursor,
  resolveToolEdit,
  type ToolCursor,
  type ToolId,
} from './tools';
