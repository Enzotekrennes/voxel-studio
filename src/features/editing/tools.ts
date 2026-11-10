/**
 * Editing tools Add, Remove and Paint as pure logic on the scene model: what a tool does
 * to the cell a ray points at, how the cells of one press-drag-release gesture are grouped
 * into a single undoable command, and what the hover cursor should show.
 * Exposes the tool identifiers, `resolveToolEdit`, `resolveToolCursor`, `ToolStroke` and
 * the color picker rule `resolvePickedColor`.
 * No Three.js and no DOM here: pointer events are handled in `pointer-controller.ts`,
 * the active tool and color live in `editing-store.ts`.
 */
import {
  EMPTY_COLOR,
  createCommand,
  applyCommand,
  type Command,
  type Scene,
  type Vec3,
  type VoxelChange,
  type VoxelEdit,
} from '../scene';

import type { RayHit, RayTarget } from './ray';

/** Identifiers of the editing tools, in toolbar order. */
export const TOOL_IDS = ['add', 'remove', 'paint'] as const;

/**
 * An editing tool: `add` places a voxel against the pointed face or on the ground,
 * `remove` empties the pointed voxel, `paint` changes its color.
 */
export type ToolId = (typeof TOOL_IDS)[number];

/** What the hover cursor shows for a tool over a cell. */
export interface ToolCursor {
  /** Cell the cursor surrounds. */
  readonly cell: Vec3;
  /** Color index the cell is previewed with, or `null` when only the outline is shown. */
  readonly fillColor: number | null;
  /** `delete` marks a voxel about to be removed; `default` otherwise. */
  readonly outline: 'default' | 'delete';
}

/**
 * Computes the change a tool makes for one ray hit, without writing anything.
 *
 * - `add`: a voxel of the active color, carrying `scene.currentStep`, in the cell that
 *   touches the pointed face, or in the ground cell. Ignored when that cell is outside the
 *   grid or already filled.
 * - `remove`: empties the pointed voxel. Ignored on the ground.
 * - `paint`: gives the pointed voxel the active color and keeps its step. Ignored on the
 *   ground and when the voxel already has that color.
 *
 * @param scene - Scene being edited; its grid and current step are read.
 * @param tool - Tool in use.
 * @param activeColor - Color index used by `add` and `paint`, 1 to 255.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @returns The requested cell content, or `null` when the tool has nothing to do there.
 */
export function resolveToolEdit(
  scene: Scene,
  tool: ToolId,
  activeColor: number,
  hit: RayHit | null,
): VoxelEdit | null {
  if (hit === null) return null;
  const { grid } = scene;

  if (tool === 'add') {
    const { x, y, z } = hit.adjacent;
    if (!grid.contains(x, y, z)) return null;
    if (grid.getColor(x, y, z) !== EMPTY_COLOR) return null;
    return { x, y, z, color: activeColor, step: scene.currentStep };
  }

  if (hit.kind !== 'voxel') return null;
  const { x, y, z } = hit.voxel;
  const current = grid.getVoxel(x, y, z);
  if (current.color === EMPTY_COLOR) return null;
  if (tool === 'remove') return { x, y, z, color: EMPTY_COLOR, step: 0 };
  if (current.color === activeColor) return null;
  return { x, y, z, color: activeColor, step: current.step };
}

/**
 * Computes what the hover cursor shows for a tool, so the user sees the effect of a click
 * before making it.
 *
 * @param scene - Scene being edited; only read.
 * @param tool - Tool in use.
 * @param activeColor - Color index used by `add` and `paint`, 1 to 255.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @returns For `add`, a preview of the active color in the cell the voxel would take; for
 *   `paint`, the same preview over the pointed voxel; for `remove`, a `delete` outline
 *   around the pointed voxel. `null` when a click would do nothing there, except for
 *   `paint` over a voxel that already has the active color, which is still outlined.
 */
export function resolveToolCursor(
  scene: Scene,
  tool: ToolId,
  activeColor: number,
  hit: RayHit | null,
): ToolCursor | null {
  if (hit === null) return null;

  if (tool === 'add') {
    const edit = resolveToolEdit(scene, tool, activeColor, hit);
    if (edit === null) return null;
    return {
      cell: { x: edit.x, y: edit.y, z: edit.z },
      fillColor: activeColor,
      outline: 'default',
    };
  }

  if (hit.kind !== 'voxel') return null;
  return tool === 'remove'
    ? { cell: hit.voxel, fillColor: null, outline: 'delete' }
    : { cell: hit.voxel, fillColor: activeColor, outline: 'default' };
}

/**
 * Computes the color the picker (Alt + click) takes from what the pointer ray reached.
 *
 * @param scene - Scene being edited; only read.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @returns The color index of the pointed voxel, 1 to 255; `null` on the ground or when
 *   nothing was reached.
 */
export function resolvePickedColor(scene: Scene, hit: RayHit | null): number | null {
  if (hit?.kind !== 'voxel') return null;
  const color = scene.grid.getColor(hit.voxel.x, hit.voxel.y, hit.voxel.z);
  return color === EMPTY_COLOR ? null : color;
}

/**
 * One press-drag-release gesture of a tool. Each cell the pointer reaches is edited at
 * once, so the user sees the gesture build up, and the whole gesture becomes one command
 * when it ends, undone and redone in one go.
 *
 * The stroke is also a {@link RayTarget} showing the grid as it was when the gesture
 * started. Rays of the gesture must be cast against the stroke, not against the grid:
 * otherwise a voxel just added under the pointer would be hit by the next pointer move
 * and get another voxel stacked on it, and removing a voxel would let the next move dig
 * into the one behind it.
 *
 * The tool, the color and the scene are fixed for the whole gesture. The grid must not be
 * written by anything else until {@link ToolStroke.finish} is called.
 */
export class ToolStroke implements RayTarget {
  /** Size of the grid being edited. */
  readonly size: Vec3;

  private readonly scene: Scene;
  private readonly tool: ToolId;
  private readonly activeColor: number;
  /** Changes made so far, by linear cell index: a cell is edited at most once. */
  private readonly changes = new Map<number, VoxelChange>();

  /**
   * Starts a gesture. Nothing is written until {@link ToolStroke.apply} is called.
   *
   * @param scene - Scene to edit.
   * @param tool - Tool used for the whole gesture.
   * @param activeColor - Color index used by `add` and `paint`, 1 to 255.
   */
  constructor(scene: Scene, tool: ToolId, activeColor: number) {
    this.scene = scene;
    this.tool = tool;
    this.activeColor = activeColor;
    this.size = scene.grid.size;
  }

  /**
   * Reads the color index a cell had when the gesture started.
   *
   * @param x - Position on the x axis.
   * @param y - Position on the y axis.
   * @param z - Position on the z axis.
   * @returns The color index before the gesture, 0 when the cell was empty or lies
   *   outside the grid.
   */
  getColor(x: number, y: number, z: number): number {
    const { grid } = this.scene;
    if (!grid.contains(x, y, z)) return EMPTY_COLOR;
    const change = this.changes.get(grid.voxelIndex(x, y, z));
    return change === undefined ? grid.getColor(x, y, z) : change.before.color;
  }

  /**
   * Applies the tool to what the pointer ray reached and adds it to the gesture.
   *
   * @param hit - Result of a ray cast against this stroke, or `null`.
   * @returns `true` when a cell was changed; `false` when the tool has nothing to do
   *   there (see {@link resolveToolEdit}) or the cell was already edited by this gesture.
   * @throws SceneError `INVALID_COLOR_INDEX` or `INVALID_STEP` when the active color or
   *   the current step of the scene is not storable; nothing is written.
   * @remarks Writes to the grid and flags the modified chunks.
   */
  apply(hit: RayHit | null): boolean {
    const edit = resolveToolEdit(this.scene, this.tool, this.activeColor, hit);
    if (edit === null) return false;
    const { grid } = this.scene;
    if (this.changes.has(grid.voxelIndex(edit.x, edit.y, edit.z))) return false;

    const step = createCommand(grid, [edit]);
    applyCommand(grid, step);
    for (const change of step.changes) this.changes.set(change.index, change);
    return step.changes.length > 0;
  }

  /**
   * Ends the gesture and gives the command that represents all of it.
   *
   * @returns The command, to record with `CommandHistory.execute` (or the `execute`
   *   action of the editing store). Its changes are already written to the grid, so
   *   executing it only records it. `changes` is empty when the gesture edited nothing.
   */
  finish(): Command {
    return { changes: [...this.changes.values()] };
  }
}
