/**
 * Public API of the editing feature: ray picking on the voxel data, the Add, Remove,
 * Paint, Box and Fill tools, the mirror symmetry, the color picker, the editing store
 * (session, active tool and color, symmetry, box preview, undo/redo, editing lock), the
 * pointer controller that drives a viewport and the keyboard shortcuts. Other features
 * import from here only.
 *
 * @module
 */
export {
  MAX_BOX_VOXELS,
  planBox,
  resolveBoxCorner,
  resolveBoxEdits,
  type BoxPlan,
  type BoxRegion,
} from './box';
export {
  DEFAULT_ACTIVE_COLOR,
  DEFAULT_TOOL,
  createEditingStore,
  editingStore,
  useEditingStore,
  type EditLock,
  type EditingSession,
  type EditingState,
} from './editing-store';
export { resolveFillEdits } from './fill';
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
  isTypingTarget,
  matchEditingShortcut,
  type EditingShortcut,
  type KeyPress,
} from './shortcuts';
export {
  NO_SYMMETRY,
  SYMMETRY_AXES,
  mirrorCell,
  mirrorCells,
  symmetryImages,
  type SymmetryAxes,
  type SymmetryAxis,
} from './symmetry';
export {
  TOOL_IDS,
  ToolStroke,
  resolvePickedColor,
  resolveToolCursor,
  resolveToolEdit,
  resolveToolEdits,
  type StrokeToolId,
  type ToolCursor,
  type ToolId,
} from './tools';
