/**
 * Editing tools as pure logic on the scene model: what Add, Remove and Paint do to the
 * cell a ray points at and to its mirror images, how the cells of one press-drag-release
 * gesture are grouped into a single undoable command, and what the hover cursor should
 * show for every tool.
 * Exposes the tool identifiers, `resolveToolEdit`, `resolveToolEdits`,
 * `resolveToolCursor`, `ToolStroke` and the color picker rule `resolvePickedColor`.
 * The Box and Fill tools have their own rules in `box.ts` and `fill.ts`.
 * No Three.js and no DOM here: pointer events are handled in `pointer-controller.ts`,
 * the active tool, color and symmetry live in `editing-store.ts`.
 */
import {
  EMPTY_COLOR,
  commandFromChanges,
  createCommand,
  applyCommand,
  type Command,
  type Scene,
  type Vec3,
  type VoxelChange,
  type VoxelEdit,
} from '../scene';

import type { RayHit, RayTarget } from './ray';
import { NO_SYMMETRY, mirrorCells, type SymmetryAxes } from './symmetry';

/** Identifiers of the editing tools, in toolbar order. */
export const TOOL_IDS = ['add', 'remove', 'paint', 'box', 'fill'] as const;

/**
 * An editing tool: `add` places a voxel against the pointed face or on the ground,
 * `remove` empties the pointed voxel, `paint` changes its color, `box` creates a solid
 * block between two corners (see `box.ts`), `fill` recolors a connected region of one
 * color (see `fill.ts`).
 */
export type ToolId = (typeof TOOL_IDS)[number];

/**
 * A tool that edits cell by cell along a press-drag-release gesture, through
 * {@link ToolStroke}. Box and Fill work on a whole set of cells at once instead.
 */
export type StrokeToolId = Exclude<ToolId, 'box' | 'fill'>;

/** What the hover cursor shows for a tool over a cell. */
export interface ToolCursor {
  /** Cell the cursor surrounds. */
  readonly cell: Vec3;
  /** Color index the cell is previewed with, or `null` when only the outline is shown. */
  readonly fillColor: number | null;
  /** `delete` marks a voxel about to be removed; `default` otherwise. */
  readonly outline: 'default' | 'delete';
  /**
   * Mirror cells the click would also act on under the symmetry setting, shown with the
   * same look as `cell`. Empty when symmetry is off.
   */
  readonly mirrors: readonly Vec3[];
}

/**
 * Finds the cell a tool acts on for one ray hit: for `add`, the cell that touches the
 * pointed face or the ground cell, when it is inside the grid; for `remove` and `paint`,
 * the pointed voxel. `null` when the hit gives the tool no cell.
 */
function resolveToolTarget(
  scene: Scene,
  tool: StrokeToolId,
  hit: RayHit | null,
): Vec3 | null {
  if (hit === null) return null;
  if (tool === 'add') {
    const { x, y, z } = hit.adjacent;
    return scene.grid.contains(x, y, z) ? hit.adjacent : null;
  }
  return hit.kind === 'voxel' ? hit.voxel : null;
}

/**
 * Computes the change a tool makes to one cell inside the grid, whether it is the cell
 * the pointer designates or one of its mirror images. `null` when the tool leaves that
 * cell as it is: `add` on a filled cell, `remove` and `paint` on an empty one, `paint`
 * on a voxel that already has the active color.
 */
function resolveCellEdit(
  scene: Scene,
  tool: StrokeToolId,
  activeColor: number,
  cell: Vec3,
): VoxelEdit | null {
  const { x, y, z } = cell;
  const current = scene.grid.getVoxel(x, y, z);
  if (tool === 'add') {
    if (current.color !== EMPTY_COLOR) return null;
    return { x, y, z, color: activeColor, step: scene.currentStep };
  }
  if (current.color === EMPTY_COLOR) return null;
  if (tool === 'remove') return { x, y, z, color: EMPTY_COLOR, step: 0 };
  if (current.color === activeColor) return null;
  return { x, y, z, color: activeColor, step: current.step };
}

/**
 * Computes the change a tool makes for one ray hit, without writing anything and without
 * symmetry.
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
  tool: StrokeToolId,
  activeColor: number,
  hit: RayHit | null,
): VoxelEdit | null {
  const target = resolveToolTarget(scene, tool, hit);
  return target === null ? null : resolveCellEdit(scene, tool, activeColor, target);
}

/**
 * Computes the changes a tool makes for one ray hit under a symmetry setting, without
 * writing anything: the rule of {@link resolveToolEdit} is applied to the designated cell
 * and to each of its mirror images, every cell judged on its own content (a mirror cell
 * already filled is not added to, an empty one is not removed or painted; a painted
 * mirror voxel keeps its own step).
 *
 * @param scene - Scene being edited; its grid and current step are read.
 * @param tool - Tool in use.
 * @param activeColor - Color index used by `add` and `paint`, 1 to 255.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @param symmetry - Axes whose mirror is on.
 * @returns One edit per cell to change, each cell at most once: a cell standing on a
 *   mirror plane is its own image and is listed a single time. Empty when the tool has
 *   nothing to do on any of the cells.
 */
export function resolveToolEdits(
  scene: Scene,
  tool: StrokeToolId,
  activeColor: number,
  hit: RayHit | null,
  symmetry: SymmetryAxes,
): VoxelEdit[] {
  const target = resolveToolTarget(scene, tool, hit);
  if (target === null) return [];
  return mirrorCells(scene.grid.size, target, symmetry)
    .map((cell) => resolveCellEdit(scene, tool, activeColor, cell))
    .filter((edit) => edit !== null);
}

/** Tool whose single-cell cursor a tool borrows while the pointer hovers. */
const CURSOR_TOOL: Readonly<Record<ToolId, StrokeToolId>> = {
  add: 'add',
  remove: 'remove',
  paint: 'paint',
  // Before the press, the box shows where its first corner would go: the Add cell.
  box: 'add',
  // The fill starts from the pointed voxel and recolors it, as Paint does.
  fill: 'paint',
};

/**
 * Computes what the hover cursor shows for a tool, so the user sees the effect of a click
 * before making it.
 *
 * @param scene - Scene being edited; only read.
 * @param tool - Tool in use.
 * @param activeColor - Color index used by the tools that color voxels, 1 to 255.
 * @param hit - What the pointer ray reached, or `null` when it reached nothing.
 * @param symmetry - Axes whose mirror is on; none by default.
 * @returns For `add` and `box`, a preview of the active color in the cell the voxel (or
 *   the first corner of the box) would take; for `paint` and `fill`, the same preview
 *   over the pointed voxel; for `remove`, a `delete` outline around the pointed voxel.
 *   `mirrors` lists the mirror cells the click would also act on: empty cells for `add`
 *   and `box`, filled ones for `remove` and `paint`; always empty for `fill`, which is
 *   not mirrored. `null` when a click would do nothing there, except for `paint` and
 *   `fill` over a voxel that already has the active color, which is still outlined.
 */
export function resolveToolCursor(
  scene: Scene,
  tool: ToolId,
  activeColor: number,
  hit: RayHit | null,
  symmetry: SymmetryAxes = NO_SYMMETRY,
): ToolCursor | null {
  const cursorTool = CURSOR_TOOL[tool];
  const cell = resolveToolTarget(scene, cursorTool, hit);
  if (cell === null) return null;

  const { grid } = scene;
  const adding = cursorTool === 'add';
  /** Whether the tool acts on a cell: `add` needs it empty, the others need it filled. */
  const actsOn = ({ x, y, z }: Vec3): boolean =>
    (grid.getColor(x, y, z) === EMPTY_COLOR) === adding;
  if (adding && !actsOn(cell)) return null;

  const mirrors =
    tool === 'fill' ? [] : mirrorCells(grid.size, cell, symmetry).slice(1).filter(actsOn);
  return cursorTool === 'remove'
    ? { cell, fillColor: null, outline: 'delete', mirrors }
    : { cell, fillColor: activeColor, outline: 'default', mirrors };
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
 * once, with its mirror images when symmetry is on, so the user sees the gesture build
 * up, and the whole gesture becomes one command when it ends, undone and redone in one
 * go, mirror cells included.
 *
 * The stroke is also a {@link RayTarget} showing the grid as it was when the gesture
 * started. Rays of the gesture must be cast against the stroke, not against the grid:
 * otherwise a voxel just added under the pointer would be hit by the next pointer move
 * and get another voxel stacked on it, and removing a voxel would let the next move dig
 * into the one behind it.
 *
 * The tool, the color, the symmetry and the scene are fixed for the whole gesture. The
 * grid must not be written by anything else until {@link ToolStroke.finish} is called.
 */
export class ToolStroke implements RayTarget {
  /** Size of the grid being edited. */
  readonly size: Vec3;

  private readonly scene: Scene;
  private readonly tool: StrokeToolId;
  private readonly activeColor: number;
  private readonly symmetry: SymmetryAxes;
  /** Changes made so far, by linear cell index: a cell is edited at most once. */
  private readonly changes = new Map<number, VoxelChange>();

  /**
   * Starts a gesture. Nothing is written until {@link ToolStroke.apply} is called.
   *
   * @param scene - Scene to edit.
   * @param tool - Tool used for the whole gesture.
   * @param activeColor - Color index used by `add` and `paint`, 1 to 255.
   * @param symmetry - Axes whose mirror is on for the whole gesture; none by default.
   */
  constructor(
    scene: Scene,
    tool: StrokeToolId,
    activeColor: number,
    symmetry: SymmetryAxes = NO_SYMMETRY,
  ) {
    this.scene = scene;
    this.tool = tool;
    this.activeColor = activeColor;
    this.symmetry = symmetry;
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
   * Applies the tool to what the pointer ray reached, and to the mirror images of that
   * cell, and adds them to the gesture.
   *
   * @param hit - Result of a ray cast against this stroke, or `null`.
   * @returns `true` when at least one cell was changed; `false` when the tool has nothing
   *   to do there (see {@link resolveToolEdits}) or every cell was already edited by this
   *   gesture.
   * @throws SceneError `INVALID_COLOR_INDEX` or `INVALID_STEP` when the active color or
   *   the current step of the scene is not storable; nothing is written.
   * @remarks Writes to the grid and flags the modified chunks.
   */
  apply(hit: RayHit | null): boolean {
    const { grid } = this.scene;
    const edits = resolveToolEdits(
      this.scene,
      this.tool,
      this.activeColor,
      hit,
      this.symmetry,
    ).filter(({ x, y, z }) => !this.changes.has(grid.voxelIndex(x, y, z)));
    if (edits.length === 0) return false;

    const step = createCommand(grid, edits);
    applyCommand(grid, step);
    for (const change of step.changes) this.changes.set(change.index, change);
    return step.changeCount > 0;
  }

  /**
   * Ends the gesture and gives the command that represents all of it.
   *
   * @returns The command, to record with `CommandHistory.execute` (or the `execute`
   *   action of the editing store). Its changes are already written to the grid, so
   *   executing it only records it. It has no change when the gesture edited nothing.
   */
  finish(): Command {
    return commandFromChanges([...this.changes.values()]);
  }
}
