/**
 * Editing commands and undo/redo history. A command stores only the difference it makes
 * to the grid (the voxels it changes, before and after), never a copy of the grid, and
 * stores it in typed arrays (10 bytes per changed voxel), so memory stays bounded on
 * large scenes.
 * Exposes the `Command` class, command creation, application and reversal, and the
 * `CommandHistory` class with its two bounds. Tools decide which voxels to edit; this
 * file does not.
 */
import { assertValidVoxel, type Vec3, type Voxel, type VoxelGrid } from './grid';

/**
 * Maximum number of commands kept for undo. 100 covers the corrections of a normal
 * editing session while capping memory: beyond it, the oldest command is forgotten.
 */
export const MAX_HISTORY_DEPTH = 100;

/**
 * Maximum number of voxel changes kept for undo, all commands together. The depth bound
 * alone does not cap memory, because one box or one fill can change hundreds of thousands
 * of voxels. Two million changes are ten times the scene size the editor is designed for
 * (200 000 voxels) and hold in 20 MB; beyond them, the oldest commands are forgotten.
 */
export const MAX_HISTORY_CHANGES = 2_000_000;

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

/**
 * One user action, undone and redone as a whole, whatever its number of voxels.
 *
 * The changes are held column by column in typed arrays: change `n` is described by the
 * `n`-th value of each array. A box of 64³ voxels would otherwise be 262 144 small
 * objects, several times heavier and slow to collect. Build commands with
 * {@link createCommand} or {@link commandFromChanges}.
 */
export class Command {
  /** Linear index of each changed cell, see `VoxelGrid.voxelIndex`; no cell twice. */
  readonly indices: Uint32Array;
  /** Color index of each cell before the command, 0 = empty. */
  readonly beforeColors: Uint8Array;
  /** Build step of each cell before the command, 0 = empty. */
  readonly beforeSteps: Uint16Array;
  /** Color index of each cell after the command, 0 = empty. */
  readonly afterColors: Uint8Array;
  /** Build step of each cell after the command, 0 = empty. */
  readonly afterSteps: Uint16Array;

  /**
   * Wraps the columns of a command. The arrays are kept, not copied, and must all have
   * the same length; prefer {@link createCommand} and {@link commandFromChanges}, which
   * guarantee it.
   *
   * @param indices - Linear index of each changed cell.
   * @param beforeColors - Color index of each cell before the command.
   * @param beforeSteps - Build step of each cell before the command.
   * @param afterColors - Color index of each cell after the command.
   * @param afterSteps - Build step of each cell after the command.
   */
  constructor(
    indices: Uint32Array,
    beforeColors: Uint8Array,
    beforeSteps: Uint16Array,
    afterColors: Uint8Array,
    afterSteps: Uint16Array,
  ) {
    this.indices = indices;
    this.beforeColors = beforeColors;
    this.beforeSteps = beforeSteps;
    this.afterColors = afterColors;
    this.afterSteps = afterSteps;
  }

  /** Number of cells changed by the action; 0 when it changes nothing. */
  get changeCount(): number {
    return this.indices.length;
  }

  /**
   * The changes as objects, one per cell, in the order they were requested. Built on
   * each read: meant for inspection and for small commands, not for loops over a large
   * one (read the typed arrays instead).
   */
  get changes(): VoxelChange[] {
    const changes: VoxelChange[] = [];
    for (let position = 0; position < this.indices.length; position += 1) {
      changes.push({
        index: this.indices[position] ?? 0,
        before: {
          color: this.beforeColors[position] ?? 0,
          step: this.beforeSteps[position] ?? 0,
        },
        after: {
          color: this.afterColors[position] ?? 0,
          step: this.afterSteps[position] ?? 0,
        },
      });
    }
    return changes;
  }
}

/**
 * Builds a command from changes already known, for instance the cells edited one after
 * the other during a gesture.
 *
 * @param changes - Changes of the command; each cell must appear at most once. Colors
 *   and steps must be storable (color 0 to 255, step 0 to 65535): they are not checked
 *   here, because the changes come from commands that were.
 * @returns The command, with the changes in the given order.
 */
export function commandFromChanges(changes: readonly VoxelChange[]): Command {
  const command = new Command(
    new Uint32Array(changes.length),
    new Uint8Array(changes.length),
    new Uint16Array(changes.length),
    new Uint8Array(changes.length),
    new Uint16Array(changes.length),
  );
  changes.forEach(({ index, before, after }, position) => {
    command.indices[position] = index;
    command.beforeColors[position] = before.color;
    command.beforeSteps[position] = before.step;
    command.afterColors[position] = after.color;
    command.afterSteps[position] = after.step;
  });
  return command;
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
 *   it has no change when the action changes nothing.
 * @throws SceneError `OUT_OF_BOUNDS`, `INVALID_COLOR_INDEX` or `INVALID_STEP` when an
 *   edit is not valid; no command is produced.
 */
export function createCommand(grid: VoxelGrid, edits: readonly VoxelEdit[]): Command {
  const indices = new Uint32Array(edits.length);
  const beforeColors = new Uint8Array(edits.length);
  const beforeSteps = new Uint16Array(edits.length);
  const afterColors = new Uint8Array(edits.length);
  const afterSteps = new Uint16Array(edits.length);

  // Position of each requested cell in the arrays, to merge the requests of one cell.
  const positions = new Map<number, number>();
  for (const { x, y, z, color, step } of edits) {
    const index = grid.voxelIndex(x, y, z);
    assertValidVoxel(color, step);
    let position = positions.get(index);
    if (position === undefined) {
      position = positions.size;
      positions.set(index, position);
      indices[position] = index;
      beforeColors[position] = grid.getColor(x, y, z);
      beforeSteps[position] = grid.getStep(x, y, z);
    }
    afterColors[position] = color;
    afterSteps[position] = step;
  }

  // Cells that end up as they were are dropped, by packing the others at the start.
  let kept = 0;
  for (let position = 0; position < positions.size; position += 1) {
    const unchanged =
      beforeColors[position] === afterColors[position] &&
      beforeSteps[position] === afterSteps[position];
    if (unchanged) continue;
    indices[kept] = indices[position] ?? 0;
    beforeColors[kept] = beforeColors[position] ?? 0;
    beforeSteps[kept] = beforeSteps[position] ?? 0;
    afterColors[kept] = afterColors[position] ?? 0;
    afterSteps[kept] = afterSteps[position] ?? 0;
    kept += 1;
  }
  // Copies of the exact length: the history must not keep the unused end of the arrays.
  return new Command(
    indices.slice(0, kept),
    beforeColors.slice(0, kept),
    beforeSteps.slice(0, kept),
    afterColors.slice(0, kept),
    afterSteps.slice(0, kept),
  );
}

/** Writes one side of every change of a command to the grid. */
function writeChanges(grid: VoxelGrid, command: Command, side: 'before' | 'after'): void {
  const colors = side === 'before' ? command.beforeColors : command.afterColors;
  const steps = side === 'before' ? command.beforeSteps : command.afterSteps;
  for (let position = 0; position < command.indices.length; position += 1) {
    const { x, y, z } = grid.voxelPosition(command.indices[position] ?? 0);
    grid.setVoxel(x, y, z, colors[position] ?? 0, steps[position] ?? 0);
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
  /** Number of voxel changes held by the undo stack, all commands together. */
  private undoChangeCount = 0;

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
   * @remarks Writes to the grid, empties the redo stack, and forgets the oldest commands
   *   while more than `MAX_HISTORY_DEPTH` commands or more than `MAX_HISTORY_CHANGES`
   *   voxel changes are recorded. The command just executed is always kept, even when it
   *   alone exceeds `MAX_HISTORY_CHANGES`, so the last action can always be undone.
   */
  execute(command: Command): boolean {
    if (command.changeCount === 0) return false;
    applyCommand(this.grid, command);
    this.record(command);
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
    this.undoChangeCount -= command.changeCount;
    revertCommand(this.grid, command);
    this.redoStack.push(command);
    return true;
  }

  /**
   * Applies again the most recently undone command.
   *
   * @returns `true` when a command was redone, `false` when there was none.
   * @remarks Writes to the grid. The bounds of the undo stack apply as in `execute`.
   */
  redo(): boolean {
    const command = this.redoStack.pop();
    if (command === undefined) return false;
    applyCommand(this.grid, command);
    this.record(command);
    return true;
  }

  /** Pushes a command on the undo stack, then forgets the oldest ones beyond the bounds. */
  private record(command: Command): void {
    this.undoStack.push(command);
    this.undoChangeCount += command.changeCount;
    while (
      this.undoStack.length > 1 &&
      (this.undoStack.length > MAX_HISTORY_DEPTH ||
        this.undoChangeCount > MAX_HISTORY_CHANGES)
    ) {
      this.undoChangeCount -= this.undoStack.shift()?.changeCount ?? 0;
    }
  }
}
