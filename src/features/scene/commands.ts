/**
 * Editing commands and undo/redo history. A command stores only the difference it makes
 * to the grid (the voxels it changes, before and after), never a copy of the grid, so
 * memory stays bounded on large scenes.
 * Exposes command creation, application and reversal, and the `CommandHistory` class.
 * Tools decide which voxels to edit; this file does not.
 */
import { assertValidVoxel, type Vec3, type Voxel, type VoxelGrid } from './grid';

/**
 * Maximum number of commands kept for undo. 100 covers the corrections of a normal
 * editing session while capping memory: beyond it, the oldest command is forgotten.
 */
export const MAX_HISTORY_DEPTH = 100;

/** Requested content for one cell, as produced by an editing tool. */
export interface VoxelEdit extends Vec3, Voxel {}

/** Difference made to one cell by a command. */
export interface VoxelChange {
  /** Linear index of the cell, see `VoxelGrid.voxelIndex`. */
  readonly index: number;
  /** Content of the cell before the command. */
  readonly before: Voxel;
  /** Content of the cell after the command. */
  readonly after: Voxel;
}

/** One user action, undone and redone as a whole, whatever its number of voxels. */
export interface Command {
  /** Cells changed by the action; each cell appears at most once. */
  readonly changes: readonly VoxelChange[];
}

/**
 * Builds the command that brings the given cells to the requested content, by comparing
 * the request with the current grid. The grid is read, not written.
 *
 * @param grid - Grid the command will be applied to, in its state before the action.
 * @param edits - Requested cells: position inside the grid, color index 1 to 255 with a
 *   step 1 to 65535, or color 0 with step 0 to empty the cell. When a cell is listed
 *   several times, the last request wins.
 * @returns The command. Cells that already hold the requested content are left out, so
 *   `changes` is empty when the action changes nothing.
 * @throws SceneError `OUT_OF_BOUNDS`, `INVALID_COLOR_INDEX` or `INVALID_STEP` when an
 *   edit is not valid; no command is produced.
 */
export function createCommand(grid: VoxelGrid, edits: readonly VoxelEdit[]): Command {
  const changesByIndex = new Map<number, VoxelChange>();
  for (const { x, y, z, color, step } of edits) {
    const index = grid.voxelIndex(x, y, z);
    assertValidVoxel(color, step);
    const before = changesByIndex.get(index)?.before ?? grid.getVoxel(x, y, z);
    changesByIndex.set(index, { index, before, after: { color, step } });
  }
  const changes = [...changesByIndex.values()].filter(
    ({ before, after }) => before.color !== after.color || before.step !== after.step,
  );
  return { changes };
}

/** Writes one side of every change of a command to the grid. */
function writeChanges(grid: VoxelGrid, command: Command, side: 'before' | 'after'): void {
  for (const change of command.changes) {
    const { x, y, z } = grid.voxelPosition(change.index);
    const voxel = change[side];
    grid.setVoxel(x, y, z, voxel.color, voxel.step);
  }
}

/**
 * Applies a command: every changed cell takes its `after` content.
 *
 * @param grid - Grid the command was created for.
 * @param command - Command to apply.
 * @throws SceneError when the command does not fit the grid (index outside the grid).
 * @remarks Writes to the grid and flags the modified chunks.
 */
export function applyCommand(grid: VoxelGrid, command: Command): void {
  writeChanges(grid, command, 'after');
}

/**
 * Reverts a command: every changed cell takes back its `before` content.
 *
 * @param grid - Grid the command was applied to.
 * @param command - Command to revert.
 * @throws SceneError when the command does not fit the grid (index outside the grid).
 * @remarks Writes to the grid and flags the modified chunks.
 */
export function revertCommand(grid: VoxelGrid, command: Command): void {
  writeChanges(grid, command, 'before');
}

/** Undo and redo stacks of the commands executed on one grid. */
export class CommandHistory {
  private readonly grid: VoxelGrid;
  private readonly undoStack: Command[] = [];
  private readonly redoStack: Command[] = [];

  /**
   * Creates an empty history.
   *
   * @param grid - Grid every command of this history is applied to.
   */
  constructor(grid: VoxelGrid) {
    this.grid = grid;
  }

  /** Whether there is a command to undo. */
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** Whether there is an undone command to redo. */
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Applies a new command and records it for undo.
   *
   * @param command - Command created for this history's grid.
   * @returns `true` when the command was applied and recorded; `false` when it has no
   *   change, in which case nothing happens and the redo stack is kept.
   * @throws SceneError when the command does not fit the grid.
   * @remarks Writes to the grid, empties the redo stack, and forgets the oldest command
   *   once more than `MAX_HISTORY_DEPTH` are recorded.
   */
  execute(command: Command): boolean {
    if (command.changes.length === 0) return false;
    applyCommand(this.grid, command);
    this.undoStack.push(command);
    if (this.undoStack.length > MAX_HISTORY_DEPTH) this.undoStack.shift();
    this.redoStack.length = 0;
    return true;
  }

  /**
   * Reverts the most recent command and makes it available for redo.
   *
   * @returns `true` when a command was undone, `false` when there was none.
   * @remarks Writes to the grid.
   */
  undo(): boolean {
    const command = this.undoStack.pop();
    if (command === undefined) return false;
    revertCommand(this.grid, command);
    this.redoStack.push(command);
    return true;
  }

  /**
   * Applies again the most recently undone command.
   *
   * @returns `true` when a command was redone, `false` when there was none.
   * @remarks Writes to the grid.
   */
  redo(): boolean {
    const command = this.redoStack.pop();
    if (command === undefined) return false;
    applyCommand(this.grid, command);
    this.undoStack.push(command);
    return true;
  }
}
