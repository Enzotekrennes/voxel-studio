/**
 * Unit tests of the mirror planes: hidden until asked for, shown axis by axis, each one
 * standing at the center of the grid.
 */
import { expect, test } from 'vitest';

import type { SceneColors } from './scene-colors';
import { createSymmetryPlanes } from './symmetry-planes';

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

const SIZE = { x: 16, y: 8, z: 10 };

test('every plane is hidden until asked for', () => {
  const planes = createSymmetryPlanes(SIZE, COLORS);

  expect(planes.object.children).toHaveLength(3);
  expect(planes.object.children.every((plane) => !plane.visible)).toBe(true);
});

test('shows the planes of the given axes and hides the others', () => {
  const planes = createSymmetryPlanes(SIZE, COLORS);
  const visible = (): boolean[] => planes.object.children.map((plane) => plane.visible);

  planes.show({ x: true, y: false, z: true });
  expect(visible()).toEqual([true, false, true]);

  planes.show({ x: false, y: true, z: false });
  expect(visible()).toEqual([false, true, false]);
});

test('each plane stands at the center of the grid', () => {
  const planes = createSymmetryPlanes(SIZE, COLORS);

  for (const plane of planes.object.children) {
    expect(plane.position.toArray()).toEqual([8, 4, 5]);
  }
});
