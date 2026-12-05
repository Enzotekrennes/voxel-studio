/**
 * Unit tests of the hover cursor: the color preview of the Add and Paint tools, the
 * dark shade with the delete outline that marks a voxel about to be removed, readable on
 * a red voxel, the block of cells of a box being dragged and the mirror images.
 */
import {
  Color,
  LineSegments,
  Mesh,
  type LineBasicMaterial,
  type MeshBasicMaterial,
  type Object3D,
} from 'three';
import { expect, test } from 'vitest';

import {
  CURSOR_DELETE_SHADE_OPACITY,
  CURSOR_FILL_OPACITY,
  CURSOR_FILL_SCALE,
} from './render-config';
import type { SceneColors } from './scene-colors';
import { MAX_CURSOR_MIRRORS, createVoxelCursor } from './voxel-cursor';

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

test('surrounds a block of cells, keeping the margin of a single cell', () => {
  const cursor = createVoxelCursor(COLORS);
  cursor.show({
    cell: { x: 1, y: 0, z: 2 },
    size: { x: 3, y: 2, z: 4 },
    fill: { r: 255, g: 0, b: 0, a: 255 },
    outline: 'default',
  });
  const { fill } = parts(cursor);
  const margin = CURSOR_FILL_SCALE - 1;

  expect(cursor.object.position.toArray()).toEqual([2.5, 1, 4]);
  expect(fill.scale.x).toBeCloseTo(3 + margin);
  expect(fill.scale.y).toBeCloseTo(2 + margin);
  expect(fill.scale.z).toBeCloseTo(4 + margin);

  // Back to one cell when no size is given.
  cursor.show({ cell: { x: 0, y: 0, z: 0 }, fill: null, outline: 'default' });
  expect(fill.scale.x).toBeCloseTo(CURSOR_FILL_SCALE);
  expect(cursor.object.position.toArray()).toEqual([0.5, 0.5, 0.5]);
});

test('repeats the cursor on the mirror images and hides the ones not asked for', () => {
  const cursor = createVoxelCursor(COLORS);
  const mirrors = cursor.object.children.slice(3);
  expect(mirrors).toHaveLength(MAX_CURSOR_MIRRORS);
  expect(mirrors.every((mirror) => !mirror.visible)).toBe(true);

  cursor.show({
    cell: { x: 1, y: 0, z: 2 },
    size: { x: 2, y: 1, z: 1 },
    mirrors: [
      { x: 13, y: 0, z: 2 },
      { x: 1, y: 0, z: 13 },
    ],
    fill: { r: 255, g: 0, b: 0, a: 255 },
    outline: 'default',
  });

  expect(mirrors.map((mirror) => mirror.visible)).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
  // Children of the cursor: offset from the block it surrounds.
  expect(mirrors[0]?.position.toArray()).toEqual([12, 0, 0]);
  expect(mirrors[1]?.position.toArray()).toEqual([0, 0, 11]);
  expect(mirrors[0]?.children[0]?.scale.x).toBeCloseTo(2 + CURSOR_FILL_SCALE - 1);

  cursor.show({ cell: { x: 0, y: 0, z: 0 }, fill: null, outline: 'default' });
  expect(mirrors.every((mirror) => !mirror.visible)).toBe(true);
});

test('draws every outline after the table layers, the previews and the mirror planes', () => {
  const cursor = createVoxelCursor(COLORS);
  const outlines: Object3D[] = [];
  const previews: Object3D[] = [];
  cursor.object.traverse((child) => {
    if (child instanceof LineSegments) outlines.push(child);
    else if (child instanceof Mesh) previews.push(child);
  });

  expect(outlines).toHaveLength(2 * (1 + MAX_CURSOR_MIRRORS));
  // Transparent pass: an outline that ignores depth writes none, so in the opaque pass
  // the table, drawn later, would cover it.
  for (const outline of outlines) {
    expect(outline).toBeInstanceOf(LineSegments);
    // Narrows the type for the compiler; never taken, the line above fails the test first.
    if (!(outline instanceof LineSegments)) continue;
    // Built by createVoxelCursor with exactly this material type.
    expect((outline.material as LineBasicMaterial).transparent).toBe(true);
    expect(outline.renderOrder).toBeGreaterThan(5);
  }
  for (const preview of previews) expect(preview.renderOrder).toBe(5);
});
