/**
 * Unit tests of the stage around the voxels: what the maquette preview changes on it
 * (plain table without the footprint of the grid, its own balance of the lights) and the
 * fade of the table into the backdrop.
 */
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import {
  FILL_LIGHT_INTENSITY,
  KEY_LIGHT_INTENSITY,
  MAQUETTE_FILL_LIGHT_INTENSITY,
  MAQUETTE_KEY_LIGHT_INTENSITY,
  TABLE_FADE_START,
} from './render-config';
import type { SceneColors } from './scene-colors';
import { createStage } from './stage';

const COLORS: SceneColors = {
  backdropCenter: '#2b2724',
  backdropEdge: '#161412',
  table: '#dacab0',
  tableFootprint: '#cebc9f',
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

/** Color stops drawn into each gradient texture, one list per gradient, in order. */
let gradients: [offset: number, color: string][][] = [];

beforeEach(() => {
  gradients = [];
  // jsdom has no 2D canvas: this stand-in records the gradients the stage draws.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const context = {
      fillStyle: '',
      fillRect: () => undefined,
      createRadialGradient: () => {
        const stops: [number, string][] = [];
        gradients.push(stops);
        return {
          addColorStop: (offset: number, color: string) => stops.push([offset, color]),
        };
      },
    };
    // Only the members the stage uses are provided.
    return context as unknown as CanvasRenderingContext2D;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Finds the flat layer of the stage painted with a color. */
function layerOfColor(group: Object3D, hex: string): Object3D {
  const found = group.children.find(
    (child) =>
      child instanceof Mesh &&
      child.material instanceof MeshStandardMaterial &&
      child.material.color.equals(new Color(hex)),
  );
  if (found === undefined) throw new Error(`No layer of color ${hex}.`);
  return found;
}

/** Reads the intensities of the key light and of the fill. */
function intensities(group: Object3D): { key: number; fill: number } {
  const key = group.children.find((child) => child instanceof DirectionalLight);
  const fill = group.children.find((child) => child instanceof HemisphereLight);
  if (key === undefined || fill === undefined) throw new Error('Missing light.');
  return { key: key.intensity, fill: fill.intensity };
}

test('the footprint of the grid shows in the editing view only: the preview table is plain', () => {
  const stage = createStage(SIZE, COLORS);
  const footprint = layerOfColor(stage.group, COLORS.tableFootprint);
  const table = layerOfColor(stage.group, COLORS.table);
  expect(footprint.visible).toBe(true);

  stage.setMaquetteRendering(true);
  expect(footprint.visible).toBe(false);
  expect(table.visible).toBe(true);

  stage.setMaquetteRendering(false);
  expect(footprint.visible).toBe(true);
});

test('the preview lights the scene with its own balance and gives the editing one back', () => {
  const stage = createStage(SIZE, COLORS);
  expect(intensities(stage.group)).toEqual({
    key: KEY_LIGHT_INTENSITY,
    fill: FILL_LIGHT_INTENSITY,
  });

  stage.setMaquetteRendering(true);
  expect(intensities(stage.group)).toEqual({
    key: MAQUETTE_KEY_LIGHT_INTENSITY,
    fill: MAQUETTE_FILL_LIGHT_INTENSITY,
  });

  stage.setMaquetteRendering(false);
  expect(intensities(stage.group)).toEqual({
    key: KEY_LIGHT_INTENSITY,
    fill: FILL_LIGHT_INTENSITY,
  });
});

test('the table stays opaque up to the start of its fade, then fades out smoothly to its edge', () => {
  createStage(SIZE, COLORS);
  // The backdrop is drawn first, the fade of the table second.
  const fade = gradients[1];
  if (fade === undefined) throw new Error('The fade of the table was not drawn.');
  const level = (color: string): number => Number(/\d+/.exec(color)?.[0]);
  const levels = fade.map(([offset, color]) => ({ offset, level: level(color) }));

  expect(levels.filter(({ offset }) => offset <= TABLE_FADE_START)).toEqual([
    { offset: 0, level: 255 },
    { offset: TABLE_FADE_START, level: 255 },
  ]);
  expect(levels.at(-1)).toEqual({ offset: 1, level: 0 });
  for (let index = 1; index < levels.length; index += 1) {
    const previous = levels[index - 1];
    const current = levels[index];
    if (previous === undefined || current === undefined) continue;
    expect(current.offset).toBeGreaterThanOrEqual(previous.offset);
    expect(current.level).toBeLessThanOrEqual(previous.level);
  }
  // Eased at both ends: the first and the last steps of the fade are its gentlest.
  const drops = levels
    .slice(2)
    .map((stop, index) => (levels[index + 1]?.level ?? 0) - stop.level);
  const middle = drops[Math.floor(drops.length / 2)] ?? 0;
  expect(drops[0]).toBeLessThan(middle);
  expect(drops.at(-1)).toBeLessThan(middle);
});
