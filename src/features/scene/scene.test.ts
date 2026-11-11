/**
 * Unit tests of the scene state: initial values, the scene name (Unicode format
 * characters removed), the step written with a voxel and the bounds of the step counters.
 */
import { expect, test } from 'vitest';

import { CommandHistory, createCommand } from './commands';
import { MAX_STEP } from './grid';
import {
  DEFAULT_SCENE_NAME,
  MAX_SCENE_NAME_LENGTH,
  assertValidStepCounters,
  createScene,
  normalizeSceneName,
  setSceneSteps,
} from './scene';
import { sceneErrorCode } from './test-support';

test('a new scene is empty, on step 1 of 1, with the default palette', () => {
  const scene = createScene({ x: 32, y: 16, z: 8 });

  expect(scene.grid.size).toEqual({ x: 32, y: 16, z: 8 });
  expect(scene.grid.voxelCount).toBe(0);
  expect(scene.currentStep).toBe(1);
  expect(scene.stepCount).toBe(1);
  expect(scene.palette.getColor(1)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
});

test('a scene takes the default name, or the given name once cleaned', () => {
  const size = { x: 8, y: 8, z: 8 };

  expect(createScene(size).name).toBe(DEFAULT_SCENE_NAME);
  expect(createScene(size, '  Maison  ').name).toBe('Maison');
  expect(createScene(size, '   ').name).toBe(DEFAULT_SCENE_NAME);
  expect(normalizeSceneName('a'.repeat(200))).toHaveLength(MAX_SCENE_NAME_LENGTH);
});

test.each([
  ['a right-to-left override', 'photo‮gpj.exe', 'photogpj.exe'],
  ['bidirectional embeddings and isolates', '‪Mai⁦son⁩‬', 'Maison'],
  ['zero-width characters', 'Pha​re‌ du‍ port⁠', 'Phare du port'],
  ['a byte order mark and a soft hyphen', '﻿Mai­son', 'Maison'],
  ['direction marks around spaces', ' ‎ Maison ‏ ', 'Maison'],
  ['nothing but format characters', '‮​﻿', DEFAULT_SCENE_NAME],
])('a scene name loses its Unicode format characters: %s', (_case, typed, stored) => {
  expect(normalizeSceneName(typed)).toBe(stored);
  expect(createScene({ x: 8, y: 8, z: 8 }, typed).name).toBe(stored);
});

test('a scene name keeps its accents, symbols and non-Latin letters', () => {
  expect(normalizeSceneName('Été ☀ 日本 — n°2')).toBe('Été ☀ 日本 — n°2');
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

test('step counters are accepted from 1 of 1 up to 65535 of 65535', () => {
  const scene = createScene({ x: 8, y: 8, z: 8 });

  setSceneSteps(scene, 3, 7);
  expect([scene.currentStep, scene.stepCount]).toEqual([3, 7]);

  setSceneSteps(scene, MAX_STEP, MAX_STEP);
  expect([scene.currentStep, scene.stepCount]).toEqual([MAX_STEP, MAX_STEP]);
  expect(
    sceneErrorCode(() => {
      assertValidStepCounters(1, 1);
    }),
  ).toBeUndefined();
});

test.each([
  ['current step 0', 0, 3],
  ['current step above the step count', 4, 3],
  ['step count above 65535', 1, MAX_STEP + 1],
  ['fractional current step', 1.5, 3],
  ['fractional step count', 1, 2.5],
  ['not a number', Number.NaN, 3],
])(
  'step counters with %s are refused and the scene is unchanged',
  (_, current, count) => {
    const scene = createScene({ x: 8, y: 8, z: 8 });
    setSceneSteps(scene, 2, 2);

    expect(
      sceneErrorCode(() => {
        setSceneSteps(scene, current, count);
      }),
    ).toBe('INVALID_STEP');
    expect([scene.currentStep, scene.stepCount]).toEqual([2, 2]);
  },
);
