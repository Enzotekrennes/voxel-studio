/**
 * Unit tests of the editing commands and of the undo/redo history: differential content
 * of a command and its storage in typed arrays, multi-voxel commands, redo stack reset,
 * history depth and bound on the number of voxel changes kept.
 */
import { describe, expect, test } from 'vitest';

import {
  Command,
  CommandHistory,
  MAX_HISTORY_CHANGES,
  MAX_HISTORY_DEPTH,
  applyCommand,
  commandFromChanges,
  createCommand,
  revertCommand,
  type VoxelEdit,
} from './commands';
import { EMPTY_VOXEL, VoxelGrid, type FilledVoxel } from './grid';
import { sceneErrorCode } from './test-support';

/**
 * Captures the full content of a grid in a comparable form.
 *
 * @param grid - Grid to capture.
 * @returns Its filled voxels, sorted by linear index.
 */
function snapshot(grid: VoxelGrid): FilledVoxel[] {
  return [...grid.filledVoxels()].sort(
    (a, b) => grid.voxelIndex(a.x, a.y, a.z) - grid.voxelIndex(b.x, b.y, b.z),
  );
}

/**
 * Lists the edits that fill a box with one color and one step.
 *
 * @param from - First corner, inclusive.
 * @param to - Opposite corner, inclusive; each coordinate at least the one of `from`.
 * @param color - Color index of the box.
 * @param step - Step of the box.
 * @returns One edit per cell of the box.
 */
function boxEdits(
  from: [number, number, number],
  to: [number, number, number],
  color: number,
  step: number,
): VoxelEdit[] {
  const edits: VoxelEdit[] = [];
  for (let z = from[2]; z <= to[2]; z += 1) {
    for (let y = from[1]; y <= to[1]; y += 1) {
      for (let x = from[0]; x <= to[0]; x += 1) {
        edits.push({ x, y, z, color, step });
      }
    }
  }
  return edits;
}

describe('creating a command', () => {
  test('records the content before and after for each changed cell, without writing', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });
    grid.setVoxel(1, 0, 0, 5, 1);

    const command = createCommand(grid, [
      { x: 1, y: 0, z: 0, color: 6, step: 2 },
      { x: 2, y: 3, z: 4, color: 7, step: 2 },
    ]);

    expect(command.changes).toEqual([
      { index: 1, before: { color: 5, step: 1 }, after: { color: 6, step: 2 } },
      {
        index: grid.voxelIndex(2, 3, 4),
        before: EMPTY_VOXEL,
        after: { color: 7, step: 2 },
      },
    ]);
    expect(grid.getVoxel(1, 0, 0)).toEqual({ color: 5, step: 1 });
    expect(grid.voxelCount).toBe(1);
  });

  test('leaves out the cells that already hold the requested content', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });
    grid.setVoxel(1, 0, 0, 5, 1);

    const command = createCommand(grid, [
      { x: 1, y: 0, z: 0, color: 5, step: 1 },
      { x: 4, y: 0, z: 0, color: 0, step: 0 },
    ]);

    expect(command.changes).toEqual([]);
  });

  test('keeps a single change per cell when a cell is requested twice', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });

    const command = createCommand(grid, [
      { x: 3, y: 3, z: 3, color: 1, step: 1 },
      { x: 3, y: 3, z: 3, color: 2, step: 1 },
    ]);

    expect(command.changes).toEqual([
      {
        index: grid.voxelIndex(3, 3, 3),
        before: EMPTY_VOXEL,
        after: { color: 2, step: 1 },
      },
    ]);
  });

  test.each([
    { edit: { x: 10, y: 0, z: 0, color: 1, step: 1 }, code: 'OUT_OF_BOUNDS' },
    { edit: { x: 0, y: 0, z: 0, color: 300, step: 1 }, code: 'INVALID_COLOR_INDEX' },
    { edit: { x: 0, y: 0, z: 0, color: 1, step: 0 }, code: 'INVALID_STEP' },
  ])('rejects an invalid edit with $code', ({ edit, code }) => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });

    expect(
      sceneErrorCode(() =>
        createCommand(grid, [{ x: 1, y: 1, z: 1, color: 1, step: 1 }, edit]),
      ),
    ).toBe(code);
    expect(grid.voxelCount).toBe(0);
  });
});

describe('applying and reverting a command', () => {
  test('apply writes the new content, revert restores color and step', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });
    grid.setVoxel(1, 0, 0, 5, 1);
    grid.setVoxel(2, 0, 0, 8, 1);
    const before = snapshot(grid);
    const command = createCommand(grid, [
      { x: 1, y: 0, z: 0, color: 6, step: 3 },
      { x: 2, y: 0, z: 0, color: 0, step: 0 },
      { x: 3, y: 0, z: 0, color: 9, step: 3 },
    ]);

    applyCommand(grid, command);
    expect(grid.getVoxel(1, 0, 0)).toEqual({ color: 6, step: 3 });
    expect(grid.getVoxel(2, 0, 0)).toEqual(EMPTY_VOXEL);
    expect(grid.getVoxel(3, 0, 0)).toEqual({ color: 9, step: 3 });

    revertCommand(grid, command);
    expect(snapshot(grid)).toEqual(before);
  });

  test('applying a command flags the chunks it touches', () => {
    const grid = new VoxelGrid({ x: 64, y: 32, z: 32 });
    const command = createCommand(grid, [
      { x: 5, y: 5, z: 5, color: 1, step: 1 },
      { x: 50, y: 5, z: 5, color: 1, step: 1 },
    ]);

    applyCommand(grid, command);

    expect(grid.listDirtyChunks()).toEqual([
      { cx: 0, cy: 0, cz: 0 },
      { cx: 1, cy: 0, cz: 0 },
    ]);
  });

  test('a command made for a larger grid is refused', () => {
    const large = new VoxelGrid({ x: 64, y: 64, z: 64 });
    const small = new VoxelGrid({ x: 4, y: 4, z: 4 });
    const command = createCommand(large, [{ x: 60, y: 60, z: 60, color: 1, step: 1 }]);

    expect(
      sceneErrorCode(() => {
        applyCommand(small, command);
      }),
    ).toBe('OUT_OF_BOUNDS');
  });
});

describe('history', () => {
  test('three actions are undone back to the initial state and redone to the final one', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    const history = new CommandHistory(grid);
    grid.setVoxel(0, 0, 0, 1, 1);
    const initial = snapshot(grid);

    history.execute(createCommand(grid, [{ x: 1, y: 0, z: 0, color: 2, step: 1 }]));
    history.execute(createCommand(grid, [{ x: 0, y: 0, z: 0, color: 0, step: 0 }]));
    history.execute(createCommand(grid, [{ x: 1, y: 0, z: 0, color: 3, step: 1 }]));
    const final = snapshot(grid);
    expect(final).toEqual([{ x: 1, y: 0, z: 0, color: 3, step: 1 }]);

    expect(history.undo()).toBe(true);
    expect(grid.getVoxel(1, 0, 0)).toEqual({ color: 2, step: 1 });
    expect(history.undo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(snapshot(grid)).toEqual(initial);
    expect(history.canUndo).toBe(false);
    expect(history.undo()).toBe(false);

    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(snapshot(grid)).toEqual(final);
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBe(false);
  });

  test('a box over existing voxels is undone and redone in one go', () => {
    const grid = new VoxelGrid({ x: 64, y: 64, z: 64 });
    const history = new CommandHistory(grid);
    grid.setVoxel(30, 30, 30, 9, 1);
    grid.setVoxel(33, 31, 30, 8, 1);
    const initial = snapshot(grid);

    const box = createCommand(grid, boxEdits([30, 30, 30], [33, 32, 31], 4, 2));
    expect(box.changes).toHaveLength(4 * 3 * 2);
    history.execute(box);

    expect(grid.voxelCount).toBe(24);
    expect(grid.getVoxel(30, 30, 30)).toEqual({ color: 4, step: 2 });
    expect(grid.getVoxel(33, 32, 31)).toEqual({ color: 4, step: 2 });

    history.undo();
    expect(snapshot(grid)).toEqual(initial);
    expect(history.canUndo).toBe(false);

    history.redo();
    expect(grid.voxelCount).toBe(24);
    expect(grid.getVoxel(33, 31, 30)).toEqual({ color: 4, step: 2 });
  });

  test('undo and redo flag the chunks they modify', () => {
    const grid = new VoxelGrid({ x: 64, y: 32, z: 32 });
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, [{ x: 40, y: 1, z: 1, color: 1, step: 1 }]));
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());

    history.undo();
    expect(grid.listDirtyChunks()).toEqual([{ cx: 1, cy: 0, cz: 0 }]);
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());

    history.redo();
    expect(grid.listDirtyChunks()).toEqual([{ cx: 1, cy: 0, cz: 0 }]);
  });

  test('a new command empties the redo stack', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    history.execute(createCommand(grid, [{ x: 1, y: 0, z: 0, color: 1, step: 1 }]));
    history.undo();
    expect(history.canRedo).toBe(true);

    history.execute(createCommand(grid, [{ x: 2, y: 0, z: 0, color: 1, step: 1 }]));

    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBe(false);
    expect(snapshot(grid)).toEqual([
      { x: 0, y: 0, z: 0, color: 1, step: 1 },
      { x: 2, y: 0, z: 0, color: 1, step: 1 },
    ]);
  });

  test('a command without change is not recorded and keeps the redo stack', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    history.undo();

    const recorded = history.execute(
      createCommand(grid, [{ x: 5, y: 5, z: 5, color: 0, step: 0 }]),
    );

    expect(recorded).toBe(false);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(true);
  });

  test('only the most recent commands can be undone once the depth is exceeded', () => {
    const grid = new VoxelGrid({ x: 256, y: 1, z: 1 });
    const history = new CommandHistory(grid);
    const extra = 5;
    for (let x = 0; x < MAX_HISTORY_DEPTH + extra; x += 1) {
      history.execute(createCommand(grid, [{ x, y: 0, z: 0, color: 1, step: 1 }]));
    }

    let undone = 0;
    while (history.undo()) undone += 1;

    expect(undone).toBe(MAX_HISTORY_DEPTH);
    expect(grid.voxelCount).toBe(extra);
    expect(grid.getColor(extra - 1, 0, 0)).toBe(1);
    expect(grid.getColor(extra, 0, 0)).toBe(0);
  });
});

/**
 * Builds a command that fills, or empties again, the first cells of a grid, directly in
 * typed arrays: large commands are cheap to build this way.
 *
 * @param cellCount - Number of cells changed, from linear index 0.
 * @param fill - `true` to fill empty cells (color 1, step 1), `false` for the reverse.
 * @returns The command.
 */
function bulkCommand(cellCount: number, fill: boolean): Command {
  const indices = Uint32Array.from({ length: cellCount }, (_, index) => index);
  const empty = () => [new Uint8Array(cellCount), new Uint16Array(cellCount)] as const;
  const filled = () =>
    [new Uint8Array(cellCount).fill(1), new Uint16Array(cellCount).fill(1)] as const;
  const [beforeColors, beforeSteps] = fill ? empty() : filled();
  const [afterColors, afterSteps] = fill ? filled() : empty();
  return new Command(indices, beforeColors, beforeSteps, afterColors, afterSteps);
}

describe('storage of a command', () => {
  test('holds one value per changed cell in each typed array', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });
    grid.setVoxel(1, 0, 0, 5, 1);

    const command = createCommand(grid, [
      { x: 1, y: 0, z: 0, color: 6, step: 300 },
      { x: 9, y: 9, z: 9, color: 255, step: 65535 },
      // Already empty: left out, so the arrays hold two changes, not three.
      { x: 4, y: 0, z: 0, color: 0, step: 0 },
    ]);

    expect(command.changeCount).toBe(2);
    expect([...command.indices]).toEqual([1, 999]);
    expect([...command.beforeColors]).toEqual([5, 0]);
    expect([...command.beforeSteps]).toEqual([1, 0]);
    expect([...command.afterColors]).toEqual([6, 255]);
    expect([...command.afterSteps]).toEqual([300, 65535]);
  });

  test('a command built from changes gives the same changes back', () => {
    const changes = [
      { index: 7, before: { color: 0, step: 0 }, after: { color: 3, step: 2 } },
      { index: 2, before: { color: 9, step: 1 }, after: { color: 0, step: 0 } },
    ];

    const command = commandFromChanges(changes);

    expect(command.changeCount).toBe(2);
    expect(command.changes).toEqual(changes);
    expect(commandFromChanges([]).changeCount).toBe(0);
  });

  test('a command built from changes is applied and reverted like any other', () => {
    const grid = new VoxelGrid({ x: 10, y: 10, z: 10 });
    grid.setVoxel(2, 0, 0, 9, 1);
    const command = commandFromChanges([
      { index: 7, before: { color: 0, step: 0 }, after: { color: 3, step: 2 } },
      { index: 2, before: { color: 9, step: 1 }, after: { color: 0, step: 0 } },
    ]);

    applyCommand(grid, command);
    expect(grid.getVoxel(7, 0, 0)).toEqual({ color: 3, step: 2 });
    expect(grid.getVoxel(2, 0, 0)).toEqual(EMPTY_VOXEL);

    revertCommand(grid, command);
    expect(grid.getVoxel(7, 0, 0)).toEqual(EMPTY_VOXEL);
    expect(grid.getVoxel(2, 0, 0)).toEqual({ color: 9, step: 1 });
  });
});

describe('bound on the voxel changes kept for undo', () => {
  // Eight commands of this size fit under the bound, nine do not.
  const cellCount = Math.floor(MAX_HISTORY_CHANGES / 8);

  test('the oldest commands are forgotten once the changes exceed the bound', () => {
    const grid = new VoxelGrid({ x: 128, y: 128, z: 128 });
    const history = new CommandHistory(grid);
    for (let executed = 0; executed < 9; executed += 1) {
      history.execute(bulkCommand(cellCount, executed % 2 === 0));
    }
    expect(grid.voxelCount).toBe(cellCount);

    let undone = 0;
    while (history.undo()) undone += 1;

    expect(undone).toBe(8);
    // The first command, which filled the cells, was forgotten: they stay filled.
    expect(grid.voxelCount).toBe(cellCount);
  });

  test('commands that fit under the bound are all kept', () => {
    const grid = new VoxelGrid({ x: 128, y: 128, z: 128 });
    const history = new CommandHistory(grid);
    for (let executed = 0; executed < 8; executed += 1) {
      history.execute(bulkCommand(cellCount, executed % 2 === 0));
    }

    let undone = 0;
    while (history.undo()) undone += 1;

    expect(undone).toBe(8);
    expect(grid.voxelCount).toBe(0);
  });

  test('a command larger than the bound can still be undone, alone', () => {
    const grid = new VoxelGrid({ x: 128, y: 128, z: 128 });
    const history = new CommandHistory(grid);
    history.execute(createCommand(grid, [{ x: 127, y: 127, z: 127, color: 2, step: 1 }]));
    history.execute(bulkCommand(MAX_HISTORY_CHANGES + 1, true));

    expect(history.undo()).toBe(true);
    expect(grid.voxelCount).toBe(1);
    expect(history.canUndo).toBe(false);
  });

  test('redoing counts the changes again', () => {
    const grid = new VoxelGrid({ x: 128, y: 128, z: 128 });
    const history = new CommandHistory(grid);
    for (let executed = 0; executed < 8; executed += 1) {
      history.execute(bulkCommand(cellCount, executed % 2 === 0));
    }
    let undone = 0;
    while (history.undo()) undone += 1;
    while (history.redo()) undone -= 1;
    expect(undone).toBe(0);
    history.execute(bulkCommand(cellCount, true));

    while (history.undo()) undone += 1;

    expect(undone).toBe(8);
  });
});
