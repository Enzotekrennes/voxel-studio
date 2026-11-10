/**
 * Unit tests of the editing tools: what Add, Remove and Paint do to the cell a ray points
 * at, the cases they ignore, the hover cursor, a drag gesture grouped into a single
 * command that undoes and redoes as a whole, and the color picker.
 */
import { describe, expect, test } from 'vitest';

import { CommandHistory, EMPTY_VOXEL, createScene, type Scene } from '../scene';

import { castRay, type RayHit, type RayTarget } from './ray';
import {
  ToolStroke,
  resolvePickedColor,
  resolveToolCursor,
  resolveToolEdit,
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
    });
    expect(resolveToolCursor(scene, 'add', 9, pickFromAbove(scene.grid, 1, 1))).toEqual({
      cell: { x: 1, y: 0, z: 1 },
      fillColor: 9,
      outline: 'default',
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
    ).toEqual({ cell: { x: 8, y: 0, z: 8 }, fillColor: null, outline: 'delete' });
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
      },
    );
    expect(
      resolveToolCursor(scene, 'paint', 9, pickFromAbove(scene.grid, 1, 1)),
    ).toBeNull();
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
