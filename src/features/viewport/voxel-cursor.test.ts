/**
 * Unit tests of the hover cursor: the color preview of the Add and Paint tools, and the
 * dark shade with the delete outline that marks a voxel about to be removed, readable on
 * a red voxel.
 */
import {
  Color,
  LineSegments,
  Mesh,
  type LineBasicMaterial,
  type MeshBasicMaterial,
} from 'three';
import { expect, test } from 'vitest';

import { CURSOR_DELETE_SHADE_OPACITY, CURSOR_FILL_OPACITY } from './render-config';
import type { SceneColors } from './scene-colors';
import { createVoxelCursor } from './voxel-cursor';

const COLORS: SceneColors = {
  backdropCenter: '#2b2724',
  backdropEdge: '#161412',
  table: '#cdba9c',
  tableFootprint: '#c2ad8d',
  gridMinor: '#3a2e20',
  gridMajor: '#2a2016',
  axisX: '#d9534b',
  axisY: '#4fa65a',
  axisZ: '#4a86d9',
  lightKey: '#fff4e6',
  lightSky: '#e8eef5',
  lightGround: '#7a6650',
  cursorInner: '#ffffff',
  cursorOuter: '#111111',
  cursorDelete: '#f27a72',
};

/** The translucent box and the inner outline of a cursor, with their materials. */
function parts(cursor: ReturnType<typeof createVoxelCursor>) {
  const [fill, inner] = cursor.object.children;
  if (!(fill instanceof Mesh) || !(inner instanceof LineSegments)) {
    throw new Error('The cursor does not hold a box then an outline.');
  }
  // Built by createVoxelCursor with exactly these material types.
  const fillMaterial = fill.material as MeshBasicMaterial;
  const innerMaterial = inner.material as LineBasicMaterial;
  return { fill, fillMaterial, innerMaterial };
}

test('previews the active color at half opacity inside a light inner outline', () => {
  const cursor = createVoxelCursor(COLORS);
  cursor.show({
    cell: { x: 1, y: 2, z: 3 },
    fill: { r: 255, g: 0, b: 0, a: 255 },
    outline: 'default',
  });
  const { fill, fillMaterial, innerMaterial } = parts(cursor);

  expect(cursor.object.visible).toBe(true);
  expect(cursor.object.position.toArray()).toEqual([1.5, 2.5, 3.5]);
  expect(fill.visible).toBe(true);
  expect(fillMaterial.opacity).toBe(CURSOR_FILL_OPACITY);
  expect(innerMaterial.color.equals(new Color(COLORS.cursorInner))).toBe(true);
});

test('shades a voxel about to be removed and outlines it in the delete color', () => {
  const cursor = createVoxelCursor(COLORS);
  cursor.show({ cell: { x: 0, y: 0, z: 0 }, fill: null, outline: 'delete' });
  const { fill, fillMaterial, innerMaterial } = parts(cursor);

  expect(fill.visible).toBe(true);
  expect(fillMaterial.opacity).toBe(CURSOR_DELETE_SHADE_OPACITY);
  expect(fillMaterial.color.equals(new Color(COLORS.cursorOuter))).toBe(true);
  expect(innerMaterial.color.equals(new Color(COLORS.cursorDelete))).toBe(true);
});

test('goes back to the color preview after a delete outline', () => {
  const cursor = createVoxelCursor(COLORS);
  cursor.show({ cell: { x: 0, y: 0, z: 0 }, fill: null, outline: 'delete' });
  cursor.show({ cell: { x: 0, y: 0, z: 0 }, fill: null, outline: 'default' });
  const { fill, fillMaterial, innerMaterial } = parts(cursor);

  expect(fill.visible).toBe(false);
  expect(fillMaterial.opacity).toBe(CURSOR_FILL_OPACITY);
  expect(innerMaterial.color.equals(new Color(COLORS.cursorInner))).toBe(true);
});
