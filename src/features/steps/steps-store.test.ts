/**
 * Unit tests of the steps store: step given to placed voxels, next step and its refusals,
 * bounds, replay position, playback driven tick by tick, and the editing lock that
 * follows the replay.
 */
import { describe, expect, test } from 'vitest';

import { castRay, createEditingStore, resolveToolEdit } from '../editing';
import {
  MAX_STEP,
  createCommand,
  createScene,
  setSceneSteps,
  type Scene,
} from '../scene';

import {
  EDIT_LOCK_EARLIER_STEP,
  EDIT_LOCK_PLAYBACK,
  createStepsStore,
} from './steps-store';

/** Everything a test needs: both stores and the scene they share. */
interface Setup {
  readonly editing: ReturnType<typeof createEditingStore>;
  readonly steps: ReturnType<typeof createStepsStore>;
  readonly scene: Scene;
}

/**
 * Lays one voxel on the ground with the rule of the Add tool, as a click would, and
 * records it through the editing store.
 *
 * @param editing - Editing store whose scene is edited.
 * @param x - Column on the x axis.
 * @param z - Column on the z axis.
 * @returns Whether the command was recorded.
 */
function placeVoxel(
  editing: ReturnType<typeof createEditingStore>,
  x: number,
  z: number,
): boolean {
  const scene = editing.getState().session?.scene;
  if (scene === undefined) throw new Error('The test needs an open scene.');
  const hit = castRay(
    scene.grid,
    { x: x + 0.5, y: 100, z: z + 0.5 },
    { x: 0, y: -1, z: 0 },
  );
  const edit = resolveToolEdit(scene, 'add', 4, hit);
  if (edit === null) throw new Error('The test expects a free ground cell.');
  return editing.getState().execute(createCommand(scene.grid, [edit]));
}

/**
 * Opens an empty 8³ scene in a new editing store followed by a new steps store.
 *
 * @returns The stores and the scene.
 */
function setup(): Setup {
  const editing = createEditingStore();
  const steps = createStepsStore(editing);
  const scene = createScene({ x: 8, y: 8, z: 8 });
  editing.getState().openScene(scene);
  return { editing, steps, scene };
}

/**
 * Opens a scene of three steps, one voxel each at x = 0, 1 and 2, built through the
 * stores as a user would.
 *
 * @returns The stores and the scene, on step 3 of 3 with the replay at rest.
 */
function setupThreeSteps(): Setup {
  const context = setup();
  placeVoxel(context.editing, 0, 0);
  context.steps.getState().nextStep();
  placeVoxel(context.editing, 1, 0);
  context.steps.getState().nextStep();
  placeVoxel(context.editing, 2, 0);
  return context;
}

/**
 * Reads the replay part of a steps store.
 *
 * @param steps - Store to read.
 * @returns The step shown and whether the replay is playing.
 */
function replay(steps: ReturnType<typeof createStepsStore>): [number, boolean] {
  return [steps.getState().viewedStep, steps.getState().playing];
}

describe('session', () => {
  test('without a scene the store is on step 1 of 1, at rest', () => {
    const steps = createStepsStore(createEditingStore());

    expect(steps.getState()).toMatchObject({
      currentStep: 1,
      stepCount: 1,
      viewedStep: 1,
      playing: false,
      playbackSpeed: 1,
    });
  });

  test('opening a scene loads its step counters and shows its last step', () => {
    const editing = createEditingStore();
    const steps = createStepsStore(editing);
    const scene = createScene({ x: 8, y: 8, z: 8 });
    setSceneSteps(scene, 3, 5);

    editing.getState().openScene(scene);

    expect(steps.getState()).toMatchObject({
      currentStep: 3,
      stepCount: 5,
      viewedStep: 5,
      playing: false,
    });
  });

  test('a store created after the scene was opened loads it too', () => {
    const editing = createEditingStore();
    const scene = createScene({ x: 8, y: 8, z: 8 });
    setSceneSteps(scene, 2, 2);
    editing.getState().openScene(scene);

    expect(createStepsStore(editing).getState().stepCount).toBe(2);
  });

  test('opening another scene ends the replay and unlocks editing', () => {
    const { editing, steps } = setupThreeSteps();
    steps.getState().play();

    editing.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));

    expect(steps.getState()).toMatchObject({
      stepCount: 1,
      viewedStep: 1,
      playing: false,
    });
    expect(editing.getState().editLock).toBeNull();
  });

  test('closing the scene goes back to step 1 of 1', () => {
    const { editing, steps } = setupThreeSteps();

    editing.getState().closeScene();

    expect(steps.getState()).toMatchObject({
      currentStep: 1,
      stepCount: 1,
      viewedStep: 1,
    });
  });
});

describe('next step', () => {
  test('voxels placed before and after the next step carry steps 1 and 2', () => {
    const { editing, steps, scene } = setup();

    placeVoxel(editing, 0, 0);
    expect(steps.getState().nextStep()).toEqual({ ok: true, step: 2 });
    placeVoxel(editing, 1, 0);

    expect(scene.grid.getStep(0, 0, 0)).toBe(1);
    expect(scene.grid.getStep(1, 0, 0)).toBe(2);
    expect(steps.getState()).toMatchObject({
      currentStep: 2,
      stepCount: 2,
      viewedStep: 2,
    });
    expect([scene.currentStep, scene.stepCount]).toEqual([2, 2]);
  });

  test('is refused while the current step is empty, and nothing changes', () => {
    const { steps, scene } = setup();

    expect(steps.getState().nextStep()).toEqual({
      ok: false,
      reason: 'current-step-empty',
    });
    expect(steps.getState().stepCount).toBe(1);
    expect(scene.stepCount).toBe(1);
  });

  test('is refused right after a step was created, until a voxel is placed in it', () => {
    const { editing, steps } = setup();
    placeVoxel(editing, 0, 0);
    steps.getState().nextStep();

    expect(steps.getState().nextStep()).toEqual({
      ok: false,
      reason: 'current-step-empty',
    });

    placeVoxel(editing, 1, 0);
    expect(steps.getState().nextStep()).toEqual({ ok: true, step: 3 });
  });

  test('is refused without a scene', () => {
    const steps = createStepsStore(createEditingStore());

    expect(steps.getState().nextStep()).toEqual({ ok: false, reason: 'no-scene' });
  });

  test('is refused during a tool gesture', () => {
    const { editing, steps } = setup();
    placeVoxel(editing, 0, 0);
    editing.getState().setStrokeActive(true);

    expect(steps.getState().nextStep()).toEqual({
      ok: false,
      reason: 'gesture-in-progress',
    });
    expect(steps.getState().stepCount).toBe(1);
  });

  test('is refused while the replay shows an earlier step', () => {
    const { steps } = setupThreeSteps();
    steps.getState().goToStep(2);

    expect(steps.getState().nextStep()).toEqual({ ok: false, reason: 'editing-locked' });
    expect(steps.getState().stepCount).toBe(3);
  });

  test('is refused once the scene has 65535 steps', () => {
    const editing = createEditingStore();
    const steps = createStepsStore(editing);
    const scene = createScene({ x: 8, y: 8, z: 8 });
    setSceneSteps(scene, MAX_STEP, MAX_STEP);
    scene.grid.setVoxel(0, 0, 0, 1, MAX_STEP);
    editing.getState().openScene(scene);

    expect(steps.getState().nextStep()).toEqual({ ok: false, reason: 'step-limit' });
    expect(scene.stepCount).toBe(MAX_STEP);
  });

  test('undoing the voxels of a step keeps the step', () => {
    const { editing, steps, scene } = setup();
    placeVoxel(editing, 0, 0);
    steps.getState().nextStep();
    placeVoxel(editing, 1, 0);

    editing.getState().undo();
    editing.getState().undo();

    expect(scene.grid.voxelCount).toBe(0);
    expect(steps.getState()).toMatchObject({ currentStep: 2, stepCount: 2 });
    expect(scene.stepCount).toBe(2);
  });
});

describe('replay position', () => {
  test('going to an earlier step shows it and locks editing', () => {
    const { editing, steps, scene } = setupThreeSteps();

    expect(steps.getState().goToStep(2)).toBe(true);

    expect(steps.getState().viewedStep).toBe(2);
    expect(editing.getState().editLock?.code).toBe(EDIT_LOCK_EARLIER_STEP);
    expect(placeVoxel(editing, 5, 5)).toBe(false);
    expect(editing.getState().undo()).toBe(false);
    expect(scene.grid.voxelCount).toBe(3);
    // The step given to new voxels does not follow the replay.
    expect(steps.getState().currentStep).toBe(3);
    expect(scene.currentStep).toBe(3);
  });

  test('going back to the last step unlocks editing', () => {
    const { editing, steps, scene } = setupThreeSteps();
    steps.getState().goToStep(1);

    steps.getState().goToStep(3);

    expect(editing.getState().editLock).toBeNull();
    expect(placeVoxel(editing, 5, 5)).toBe(true);
    expect(scene.grid.getStep(5, 0, 5)).toBe(3);
  });

  test.each([0, 4, 1.5, Number.NaN])('step %d of 3 is out of range', (step) => {
    const { steps } = setupThreeSteps();

    expect(() => steps.getState().goToStep(step)).toThrow(RangeError);
    expect(steps.getState().viewedStep).toBe(3);
  });

  test('the replay does not move during a tool gesture', () => {
    const { editing, steps } = setupThreeSteps();
    editing.getState().setStrokeActive(true);

    expect(steps.getState().goToStep(1)).toBe(false);
    expect(steps.getState().play()).toBe(false);
    steps.getState().stop();

    expect(replay(steps)).toEqual([3, false]);
    expect(editing.getState().editLock).toBeNull();
  });

  test('the replay does not move without a scene', () => {
    const steps = createStepsStore(createEditingStore());

    expect(steps.getState().goToStep(1)).toBe(false);
    expect(steps.getState().play()).toBe(false);
  });
});

describe('playback', () => {
  test('from the last step, play restarts at step 1 and each tick shows one more step', () => {
    const { steps } = setupThreeSteps();

    expect(steps.getState().play()).toBe(true);
    expect(replay(steps)).toEqual([1, true]);

    steps.getState().tick();
    expect(replay(steps)).toEqual([2, true]);
  });

  test('playback stops by itself on the last step and unlocks editing', () => {
    const { editing, steps } = setupThreeSteps();
    steps.getState().play();
    expect(editing.getState().editLock?.code).toBe(EDIT_LOCK_PLAYBACK);

    steps.getState().tick();
    steps.getState().tick();

    expect(replay(steps)).toEqual([3, false]);
    expect(editing.getState().editLock).toBeNull();

    steps.getState().tick();
    expect(replay(steps)).toEqual([3, false]);
  });

  test('editing is refused during playback', () => {
    const { editing, steps, scene } = setupThreeSteps();
    steps.getState().play();

    expect(placeVoxel(editing, 5, 5)).toBe(false);
    expect(scene.grid.voxelCount).toBe(3);
    expect(steps.getState().nextStep()).toEqual({ ok: false, reason: 'editing-locked' });
  });

  test('pause keeps the step shown, ticks do nothing, play resumes from there', () => {
    const { editing, steps } = setupThreeSteps();
    steps.getState().play();
    steps.getState().tick();

    steps.getState().pause();
    steps.getState().tick();

    expect(replay(steps)).toEqual([2, false]);
    expect(editing.getState().editLock?.code).toBe(EDIT_LOCK_EARLIER_STEP);

    expect(steps.getState().play()).toBe(true);
    expect(replay(steps)).toEqual([2, true]);
    steps.getState().tick();
    expect(replay(steps)).toEqual([3, false]);
  });

  test('stop ends playback, shows the last step and unlocks editing', () => {
    const { editing, steps } = setupThreeSteps();
    steps.getState().play();

    steps.getState().stop();

    expect(replay(steps)).toEqual([3, false]);
    expect(editing.getState().editLock).toBeNull();
  });

  test('going to a step during playback pauses on that step', () => {
    const { steps } = setupThreeSteps();
    steps.getState().play();

    steps.getState().goToStep(2);

    expect(replay(steps)).toEqual([2, false]);
  });

  test('a scene with a single step has nothing to play', () => {
    const { editing, steps } = setup();
    placeVoxel(editing, 0, 0);

    expect(steps.getState().play()).toBe(false);
    expect(replay(steps)).toEqual([1, false]);
    expect(editing.getState().editLock).toBeNull();
  });

  test('the speed is selectable and kept across scenes', () => {
    const { editing, steps } = setup();

    steps.getState().setPlaybackSpeed(2);
    editing.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));

    expect(steps.getState().playbackSpeed).toBe(2);
  });
});

describe('lock of another feature', () => {
  test('is left in place by the replay', () => {
    const { editing, steps } = setupThreeSteps();
    const foreign = { code: 'test/locked', reason: 'Locked by the test.' };
    editing.getState().setEditLock(foreign);

    steps.getState().goToStep(2);
    steps.getState().goToStep(3);

    expect(editing.getState().editLock).toEqual(foreign);
  });
});
