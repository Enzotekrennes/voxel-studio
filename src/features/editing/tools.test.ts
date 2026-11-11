/**
 * Unit tests of the editing tools: what Add, Remove and Paint do to the cell a ray points
 * at, the cases they ignore, the hover cursor of every tool, a drag gesture grouped into
 * a single command that undoes and redoes as a whole, the mirror cells edited with it
 * when symmetry is on, and the color picker.
 */
import { describe, expect, test } from 'vitest';

import { CommandHistory, EMPTY_VOXEL, createScene, type Scene } from '../scene';

import { castRay, type RayHit, type RayTarget } from './ray';
import { NO_SYMMETRY } from './symmetry';
import {
  ToolStroke,
  resolvePickedColor,
  resolveToolCursor,
  resolveToolEdit,
  resolveToolEdits,
} from './tools';

/**
 * Builds a 16³ scene on step 3 holding one voxel of color 5, step 1, at (8, 0, 8).
 *
 * @returns The scene.
 */
function sceneWithOneVoxel(): Scene {
  const scene = createScene({ x: 16, y: 16, z: 16 });
  scene.grid.setVoxel(8, 0, 8, 5, 1);
  scene.stepCount = 3;
  scene.currentStep = 3;
  return scene;
}

/**
 * Casts a vertical ray going down over a column, as a pointer seen from above would.
 *
 * @param target - Grid or stroke to pick in.
 * @param x - Column on the x axis.
 * @param z - Column on the z axis.
 * @returns What the ray reaches.
 */
function pickFromAbove(target: RayTarget, x: number, z: number): RayHit | null {
  return castRay(target, { x: x + 0.5, y: 100, z: z + 0.5 }, { x: 0, y: -1, z: 0 });
}

/**
 * Casts a horizontal ray along −x at a given height and depth, as a pointer seen from
 * the +x side would.
 *
 * @param target - Grid or stroke to pick in.
 * @param y - Height of the ray.
 * @param z - Depth of the ray.
 * @returns What the ray reaches.
 */
function pickFromTheSide(target: RayTarget, y: number, z: number): RayHit | null {
  return castRay(target, { x: 100, y: y + 0.5, z: z + 0.5 }, { x: -1, y: 0, z: 0 });
}

describe('Add', () => {
  test('places a voxel of the active color and current step against the pointed face', () => {
    const scene = sceneWithOneVoxel();

    const onTop = resolveToolEdit(scene, 'add', 9, pickFromAbove(scene.grid, 8, 8));
    const onSide = resolveToolEdit(scene, 'add', 9, pickFromTheSide(scene.grid, 0, 8));

    expect(onTop).toEqual({ x: 8, y: 1, z: 8, color: 9, step: 3 });
    expect(onSide).toEqual({ x: 9, y: 0, z: 8, color: 9, step: 3 });
  });

  test('places a voxel on the ground cell under the pointer', () => {
    const scene = sceneWithOneVoxel();

    const edit = resolveToolEdit(scene, 'add', 9, pickFromAbove(scene.grid, 2, 13));

    expect(edit).toEqual({ x: 2, y: 0, z: 13, color: 9, step: 3 });
  });

  test('is ignored when the cell against the face is outside the grid', () => {
    const scene = createScene({ x: 16, y: 16, z: 16 });
    scene.grid.setVoxel(15, 15, 4, 5, 1);

    expect(resolveToolEdit(scene, 'add', 9, pickFromAbove(scene.grid, 15, 4))).toBeNull();
    expect(
      resolveToolEdit(scene, 'add', 9, pickFromTheSide(scene.grid, 15, 4)),
    ).toBeNull();
  });

  test('is ignored when the target cell is already filled', () => {
    const scene = sceneWithOneVoxel();
    const hit = pickFromAbove(scene.grid, 8, 8);
    scene.grid.setVoxel(8, 1, 8, 2, 1);

    expect(resolveToolEdit(scene, 'add', 9, hit)).toBeNull();
  });

  test('is ignored when the pointer reaches nothing', () => {
    expect(resolveToolEdit(sceneWithOneVoxel(), 'add', 9, null)).toBeNull();
  });
});

describe('Remove', () => {
  test('empties the pointed voxel', () => {
    const scene = sceneWithOneVoxel();

    const edit = resolveToolEdit(scene, 'remove', 9, pickFromAbove(scene.grid, 8, 8));

    expect(edit).toEqual({ x: 8, y: 0, z: 8, color: 0, step: 0 });
  });

  test('is ignored on the ground and when the pointer reaches nothing', () => {
    const scene = sceneWithOneVoxel();

    expect(
      resolveToolEdit(scene, 'remove', 9, pickFromAbove(scene.grid, 2, 2)),
    ).toBeNull();
    expect(resolveToolEdit(scene, 'remove', 9, null)).toBeNull();
  });
});

describe('Paint', () => {
  test('gives the pointed voxel the active color and keeps its step', () => {
    const scene = sceneWithOneVoxel();

    const edit = resolveToolEdit(scene, 'paint', 9, pickFromAbove(scene.grid, 8, 8));

    expect(edit).toEqual({ x: 8, y: 0, z: 8, color: 9, step: 1 });
  });

  test('is ignored when the voxel already has the active color', () => {
    const scene = sceneWithOneVoxel();

    expect(
      resolveToolEdit(scene, 'paint', 5, pickFromAbove(scene.grid, 8, 8)),
    ).toBeNull();
  });

  test('is ignored on the ground', () => {
    const scene = sceneWithOneVoxel();

    expect(
      resolveToolEdit(scene, 'paint', 9, pickFromAbove(scene.grid, 2, 2)),
    ).toBeNull();
  });
});

describe('hover cursor', () => {
  test('Add previews the active color in the cell the voxel would take', () => {
    const scene = sceneWithOneVoxel();

    expect(resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 8, 8))).toEqual({
      cell: { x: 8, y: 1, z: 8 },
      fillColor: 9,
      outline: 'default',
      mirrors: [],
    });
    expect(resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 1, 1))).toEqual({
      cell: { x: 1, y: 0, z: 1 },
      fillColor: 9,
      outline: 'default',
      mirrors: [],
    });
  });

  test('Add shows nothing where a click would be ignored', () => {
    const scene = createScene({ x: 16, y: 16, z: 16 });
    scene.grid.setVoxel(3, 15, 3, 5, 1);

    expect(
      resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 3, 3)),
    ).toBeNull();
    expect(resolveToolCursor(scene, 'add', 9, null)).toBeNull();
  });

  test('Remove outlines the pointed voxel in the delete style, without preview', () => {
    const scene = sceneWithOneVoxel();

    expect(
      resolveToolCursor(scene, 'remove', 9, pickFromAbove(scene.grid, 8, 8)),
    ).toEqual({
      cell: { x: 8, y: 0, z: 8 },
      fillColor: null,
      outline: 'delete',
      mirrors: [],
    });
    expect(
      resolveToolCursor(scene, 'remove', 9, pickFromAbove(scene.grid, 1, 1)),
    ).toBeNull();
  });

  test('Paint previews the active color over the pointed voxel', () => {
    const scene = sceneWithOneVoxel();

    expect(resolveToolCursor(scene, 'paint', 9, pickFromAbove(scene.grid, 8, 8))).toEqual(
      {
        cell: { x: 8, y: 0, z: 8 },
        fillColor: 9,
        outline: 'default',
        mirrors: [],
      },
    );
    expect(
      resolveToolCursor(scene, 'paint', 9, pickFromAbove(scene.grid, 1, 1)),
    ).toBeNull();
  });

  test('Box shows where its first corner would go, as Add does', () => {
    const scene = sceneWithOneVoxel();

    expect(resolveToolCursor(scene, 'box', 9, pickFromAbove(scene.grid, 8, 8))).toEqual(
      resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 8, 8)),
    );
    expect(
      resolveToolCursor(scene, 'box', 9, pickFromAbove(scene.grid, 1, 1))?.cell,
    ).toEqual({ x: 1, y: 0, z: 1 });
  });

  test('Fill previews the active color over the pointed voxel, never mirrored', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(7, 0, 8, 5, 1);
    const mirrored = { ...NO_SYMMETRY, x: true };

    expect(
      resolveToolCursor(scene, 'fill', 9, pickFromAbove(scene.grid, 8, 8), mirrored),
    ).toEqual({
      cell: { x: 8, y: 0, z: 8 },
      fillColor: 9,
      outline: 'default',
      mirrors: [],
    });
    expect(
      resolveToolCursor(scene, 'fill', 9, pickFromAbove(scene.grid, 1, 1)),
    ).toBeNull();
  });

  test('with symmetry, lists the mirror cells the click would also act on', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(7, 0, 8, 5, 1);
    const mirrored = { ...NO_SYMMETRY, x: true };

    // Add on the ground: the mirror cell is empty too.
    expect(
      resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 2, 3), mirrored)
        ?.mirrors,
    ).toEqual([{ x: 13, y: 0, z: 3 }]);
    // Add next to the voxel at (7, 0, 8): its mirror cell (9, 0, 8) is empty.
    expect(
      resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 6, 8), mirrored)
        ?.mirrors,
    ).toEqual([{ x: 9, y: 0, z: 8 }]);
    // Add where the mirror cell is filled: nothing would be added there.
    scene.grid.setVoxel(13, 0, 3, 5, 1);
    expect(
      resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 2, 3), mirrored)
        ?.mirrors,
    ).toEqual([]);
    // Remove and Paint: only mirror cells that hold a voxel.
    expect(
      resolveToolCursor(scene, 'remove', 9, pickFromAbove(scene.grid, 8, 8), mirrored)
        ?.mirrors,
    ).toEqual([{ x: 7, y: 0, z: 8 }]);
    scene.grid.setVoxel(4, 0, 4, 5, 1);
    expect(
      resolveToolCursor(scene, 'paint', 9, pickFromAbove(scene.grid, 4, 4), mirrored)
        ?.mirrors,
    ).toEqual([]);
  });
});

describe('symmetry', () => {
  test.each([
    ['x', { x: 13, y: 0, z: 13 }],
    ['y', { x: 2, y: 15, z: 13 }],
    ['z', { x: 2, y: 0, z: 2 }],
  ] as const)('Add on the %s axis also places the mirror voxel', (axis, mirror) => {
    const scene = sceneWithOneVoxel();

    const edits = resolveToolEdits(scene, 'add', 9, pickFromAbove(scene.grid, 2, 13), {
      ...NO_SYMMETRY,
      [axis]: true,
    });

    expect(edits).toEqual([
      { x: 2, y: 0, z: 13, color: 9, step: 3 },
      { ...mirror, color: 9, step: 3 },
    ]);
  });

  test('two axes place four voxels, three axes eight', () => {
    const scene = sceneWithOneVoxel();
    const hit = pickFromAbove(scene.grid, 2, 13);

    const two = resolveToolEdits(scene, 'add', 9, hit, { x: true, y: false, z: true });
    const three = resolveToolEdits(scene, 'add', 9, hit, { x: true, y: true, z: true });

    expect(two).toHaveLength(4);
    expect(two).toEqual(
      expect.arrayContaining([
        { x: 2, y: 0, z: 13, color: 9, step: 3 },
        { x: 13, y: 0, z: 13, color: 9, step: 3 },
        { x: 2, y: 0, z: 2, color: 9, step: 3 },
        { x: 13, y: 0, z: 2, color: 9, step: 3 },
      ]),
    );
    expect(three).toHaveLength(8);
    expect(three).toContainEqual({ x: 13, y: 15, z: 2, color: 9, step: 3 });
  });

  test('a cell on the mirror plane is edited once', () => {
    const scene = createScene({ x: 15, y: 8, z: 15 });

    const edits = resolveToolEdits(scene, 'add', 9, pickFromAbove(scene.grid, 7, 4), {
      ...NO_SYMMETRY,
      x: true,
    });

    expect(edits).toEqual([{ x: 7, y: 0, z: 4, color: 9, step: 1 }]);
  });

  test('without symmetry, gives the edit of the pointed cell alone', () => {
    const scene = sceneWithOneVoxel();
    const hit = pickFromAbove(scene.grid, 2, 13);

    expect(resolveToolEdits(scene, 'add', 9, hit, NO_SYMMETRY)).toEqual([
      resolveToolEdit(scene, 'add', 9, hit),
    ]);
    expect(resolveToolEdits(scene, 'add', 9, null, NO_SYMMETRY)).toEqual([]);
  });

  test('a mirrored Add stroke is one command: undo removes the voxel and its mirror', () => {
    const scene = sceneWithOneVoxel();
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'add', 9, { ...NO_SYMMETRY, x: true });

    expect(stroke.apply(pickFromAbove(stroke, 2, 3))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 3, 3))).toBe(true);
    history.execute(stroke.finish());

    expect(scene.grid.getVoxel(2, 0, 3)).toEqual({ color: 9, step: 3 });
    expect(scene.grid.getVoxel(13, 0, 3)).toEqual({ color: 9, step: 3 });
    expect(scene.grid.getVoxel(12, 0, 3)).toEqual({ color: 9, step: 3 });
    expect(scene.grid.voxelCount).toBe(5);

    expect(history.undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
    expect(history.canUndo).toBe(false);

    expect(history.redo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(5);
  });

  test('a stroke that reaches a cell and later its mirror edits each once', () => {
    const scene = sceneWithOneVoxel();
    const stroke = new ToolStroke(scene, 'add', 9, { ...NO_SYMMETRY, x: true });

    expect(stroke.apply(pickFromAbove(stroke, 2, 3))).toBe(true);
    // The mirror cell was written by the first step; the stroke still sees the ground.
    expect(stroke.apply(pickFromAbove(stroke, 13, 3))).toBe(false);

    expect(scene.grid.voxelCount).toBe(3);
    expect(stroke.finish().changes).toHaveLength(2);
  });

  test('Add leaves a mirror cell that is already filled as it is', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(13, 0, 3, 5, 1);
    const stroke = new ToolStroke(scene, 'add', 9, { ...NO_SYMMETRY, x: true });

    stroke.apply(pickFromAbove(stroke, 2, 3));

    expect(scene.grid.getVoxel(2, 0, 3)).toEqual({ color: 9, step: 3 });
    expect(scene.grid.getVoxel(13, 0, 3)).toEqual({ color: 5, step: 1 });
    expect(stroke.finish().changes).toHaveLength(1);
  });

  test('Remove empties the pointed voxel and its mirror, in one command', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(7, 0, 8, 6, 2);
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'remove', 9, { ...NO_SYMMETRY, x: true });

    stroke.apply(pickFromAbove(stroke, 8, 8));
    history.execute(stroke.finish());
    expect(scene.grid.voxelCount).toBe(0);

    history.undo();
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
    expect(scene.grid.getVoxel(7, 0, 8)).toEqual({ color: 6, step: 2 });
  });

  test('Paint recolors the mirror voxel and keeps the step of each', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(7, 0, 8, 6, 2);
    const stroke = new ToolStroke(scene, 'paint', 9, { ...NO_SYMMETRY, x: true });

    stroke.apply(pickFromAbove(stroke, 8, 8));

    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 9, step: 1 });
    expect(scene.grid.getVoxel(7, 0, 8)).toEqual({ color: 9, step: 2 });
  });
});

describe('drag gesture', () => {
  test('writes each cell at once and yields one command for the whole gesture', () => {
    const scene = sceneWithOneVoxel();
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'add', 9);

    expect(stroke.apply(pickFromAbove(stroke, 1, 1))).toBe(true);
    expect(scene.grid.getVoxel(1, 0, 1)).toEqual({ color: 9, step: 3 });
    expect(stroke.apply(pickFromAbove(stroke, 2, 1))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 3, 1))).toBe(true);

    const command = stroke.finish();
    expect(command.changes).toHaveLength(3);
    expect(history.execute(command)).toBe(true);
    expect(scene.grid.voxelCount).toBe(4);

    expect(history.undo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(1);
    expect(scene.grid.getVoxel(2, 0, 1)).toEqual(EMPTY_VOXEL);
    expect(history.canUndo).toBe(false);

    expect(history.redo()).toBe(true);
    expect(scene.grid.voxelCount).toBe(4);
    expect(scene.grid.getVoxel(3, 0, 1)).toEqual({ color: 9, step: 3 });
  });

  test('staying over the same spot while adding does not stack voxels', () => {
    const scene = sceneWithOneVoxel();
    const stroke = new ToolStroke(scene, 'add', 9);

    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(false);
    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(false);

    expect(scene.grid.voxelCount).toBe(2);
    expect(scene.grid.getColor(8, 2, 8)).toBe(0);
    expect(stroke.finish().changes).toHaveLength(1);
  });

  test('staying over the same spot while removing does not dig into the voxels behind', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(8, 1, 8, 5, 1);
    scene.grid.setVoxel(8, 2, 8, 5, 1);
    const stroke = new ToolStroke(scene, 'remove', 9);

    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(false);

    expect(scene.grid.getColor(8, 2, 8)).toBe(0);
    expect(scene.grid.getColor(8, 1, 8)).toBe(5);
    expect(scene.grid.voxelCount).toBe(2);
  });

  test('a removing drag is undone in one go and restores colors and steps', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(9, 0, 8, 6, 2);
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'remove', 9);

    stroke.apply(pickFromAbove(stroke, 8, 8));
    stroke.apply(pickFromAbove(stroke, 9, 8));
    stroke.apply(pickFromAbove(stroke, 10, 8));
    history.execute(stroke.finish());
    expect(scene.grid.voxelCount).toBe(0);

    history.undo();

    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
    expect(scene.grid.getVoxel(9, 0, 8)).toEqual({ color: 6, step: 2 });
  });

  test('a painting drag repaints each voxel once and keeps the steps', () => {
    const scene = sceneWithOneVoxel();
    scene.grid.setVoxel(9, 0, 8, 6, 2);
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'paint', 9);

    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 9, 8))).toBe(true);
    expect(stroke.apply(pickFromAbove(stroke, 8, 8))).toBe(false);
    history.execute(stroke.finish());

    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 9, step: 1 });
    expect(scene.grid.getVoxel(9, 0, 8)).toEqual({ color: 9, step: 2 });

    history.undo();
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
    expect(scene.grid.getVoxel(9, 0, 8)).toEqual({ color: 6, step: 2 });
  });

  test('a gesture that edits nothing yields a command the history does not record', () => {
    const scene = sceneWithOneVoxel();
    const history = new CommandHistory(scene.grid);
    const stroke = new ToolStroke(scene, 'remove', 9);

    expect(stroke.apply(pickFromAbove(stroke, 1, 1))).toBe(false);
    expect(stroke.apply(null)).toBe(false);

    expect(history.execute(stroke.finish())).toBe(false);
    expect(history.canUndo).toBe(false);
  });

  test('the stroke shows the grid as it was when the gesture started', () => {
    const scene = sceneWithOneVoxel();
    const stroke = new ToolStroke(scene, 'remove', 9);

    stroke.apply(pickFromAbove(stroke, 8, 8));

    expect(scene.grid.getColor(8, 0, 8)).toBe(0);
    expect(stroke.getColor(8, 0, 8)).toBe(5);
    expect(stroke.getColor(-1, 0, 0)).toBe(0);
    expect(stroke.size).toEqual({ x: 16, y: 16, z: 16 });
  });
});

describe('color picker', () => {
  test('takes the color of the pointed voxel without changing the grid', () => {
    const scene = sceneWithOneVoxel();

    expect(resolvePickedColor(scene, pickFromAbove(scene.grid, 8, 8))).toBe(5);
    expect(scene.grid.voxelCount).toBe(1);
    expect(scene.grid.getVoxel(8, 0, 8)).toEqual({ color: 5, step: 1 });
  });

  test('takes nothing on the ground or when the ray reaches nothing', () => {
    const scene = sceneWithOneVoxel();

    expect(resolvePickedColor(scene, pickFromAbove(scene.grid, 2, 3))).toBeNull();
    expect(resolvePickedColor(scene, null)).toBeNull();
  });
});
