/**
 * Unit tests of the scene state: initial values and the step written with a voxel.
 */
import { expect, test } from 'vitest';

import { CommandHistory, createCommand } from './commands';
import { createScene } from './scene';
import { sceneErrorCode } from './test-support';

test('a new scene is empty, on step 1 of 1, with the default palette', () => {
  const scene = createScene({ x: 32, y: 16, z: 8 });

  expect(scene.grid.size).toEqual({ x: 32, y: 16, z: 8 });
  expect(scene.grid.voxelCount).toBe(0);
  expect(scene.currentStep).toBe(1);
  expect(scene.stepCount).toBe(1);
  expect(scene.palette.getColor(1)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
});

test.each([0, 300])('a scene of size %d is refused', (length) => {
  expect(sceneErrorCode(() => createScene({ x: length, y: 32, z: 32 }))).toBe(
    'INVALID_SIZE',
  );
});

test('each scene has its own grid and palette', () => {
  const first = createScene({ x: 8, y: 8, z: 8 });
  const second = createScene({ x: 8, y: 8, z: 8 });

  first.grid.setVoxel(0, 0, 0, 1, 1);
  first.palette.setColor(1, { r: 9, g: 9, b: 9, a: 255 });

  expect(second.grid.voxelCount).toBe(0);
  expect(second.palette.getColor(1)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
});

test('voxels placed after moving to the next step carry that step', () => {
  const scene = createScene({ x: 8, y: 8, z: 8 });
  const history = new CommandHistory(scene.grid);

  history.execute(
    createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 3, step: scene.currentStep }]),
  );
  scene.stepCount += 1;
  scene.currentStep = scene.stepCount;
  history.execute(
    createCommand(scene.grid, [{ x: 1, y: 0, z: 0, color: 3, step: scene.currentStep }]),
  );

  expect(scene.grid.getStep(0, 0, 0)).toBe(1);
  expect(scene.grid.getStep(1, 0, 0)).toBe(2);
});
