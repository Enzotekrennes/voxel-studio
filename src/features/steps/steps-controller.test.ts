/**
 * Tests of the steps controller against a stand-in viewport and a simulated clock: the
 * step threshold follows the replay position, and the replay advances at the interval
 * of the selected speed, up to the last step.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { createEditingStore } from '../editing';
import { createScene, setSceneSteps } from '../scene';
import { ALL_STEPS_VISIBLE } from '../viewport';

import { attachStepsController, type StepsViewport } from './steps-controller';
import { STEP_PLAYBACK_INTERVAL_MS, createStepsStore } from './steps-store';

/**
 * Opens a scene of four steps and attaches a controller to a stand-in viewport.
 *
 * @returns The steps store, the recorded threshold calls and the detach function.
 */
function setup(): {
  steps: ReturnType<typeof createStepsStore>;
  setMaxVisibleStep: ReturnType<typeof vi.fn<StepsViewport['setMaxVisibleStep']>>;
  detach: () => void;
} {
  const editing = createEditingStore();
  const steps = createStepsStore(editing);
  const scene = createScene({ x: 8, y: 8, z: 8 });
  setSceneSteps(scene, 4, 4);
  editing.getState().openScene(scene);
  const setMaxVisibleStep = vi.fn<StepsViewport['setMaxVisibleStep']>();
  const detach = attachStepsController({ setMaxVisibleStep }, steps);
  return { steps, setMaxVisibleStep, detach };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('step threshold', () => {
  test('every step is shown when the controller is attached on the last step', () => {
    const { setMaxVisibleStep } = setup();

    expect(setMaxVisibleStep.mock.calls).toEqual([[ALL_STEPS_VISIBLE]]);
  });

  test('going to step n shows steps 1 to n, and the last step shows everything', () => {
    const { steps, setMaxVisibleStep } = setup();

    steps.getState().goToStep(2);
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(2);

    steps.getState().goToStep(1);
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(1);

    steps.getState().goToStep(4);
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(ALL_STEPS_VISIBLE);
  });

  test('a controller attached during a replay applies the step already shown', () => {
    const { steps, detach } = setup();
    steps.getState().goToStep(3);
    detach();
    const setMaxVisibleStep = vi.fn<StepsViewport['setMaxVisibleStep']>();

    attachStepsController({ setMaxVisibleStep }, steps);

    expect(setMaxVisibleStep.mock.calls).toEqual([[3]]);
  });

  test('the viewport is not touched when nothing about the replay position changes', () => {
    const { steps, setMaxVisibleStep } = setup();
    setMaxVisibleStep.mockClear();

    steps.getState().setPlaybackSpeed(2);
    steps.getState().pause();

    expect(setMaxVisibleStep).not.toHaveBeenCalled();
  });
});

describe('replay clock', () => {
  test('playing shows one more step per interval and stops on the last one', () => {
    const { steps, setMaxVisibleStep } = setup();

    steps.getState().play();
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(1);

    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS - 1);
    expect(steps.getState().viewedStep).toBe(1);

    vi.advanceTimersByTime(1);
    expect(steps.getState().viewedStep).toBe(2);
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(2);

    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS * 2);
    expect(steps.getState()).toMatchObject({ viewedStep: 4, playing: false });
    expect(setMaxVisibleStep).toHaveBeenLastCalledWith(ALL_STEPS_VISIBLE);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('pause stops the clock, play starts it again', () => {
    const { steps } = setup();
    steps.getState().play();
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS);

    steps.getState().pause();
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS * 5);
    expect(steps.getState().viewedStep).toBe(2);
    expect(vi.getTimerCount()).toBe(0);

    steps.getState().play();
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS);
    expect(steps.getState().viewedStep).toBe(3);
  });

  test('at double speed a step lasts half the interval', () => {
    const { steps } = setup();
    steps.getState().setPlaybackSpeed(2);

    steps.getState().play();
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS / 2);

    expect(steps.getState().viewedStep).toBe(2);
  });

  test('at half speed a step lasts twice the interval', () => {
    const { steps } = setup();
    steps.getState().setPlaybackSpeed(0.5);

    steps.getState().play();
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS);
    expect(steps.getState().viewedStep).toBe(1);

    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS);
    expect(steps.getState().viewedStep).toBe(2);
  });

  test('a detached controller no longer advances the replay nor touches the viewport', () => {
    const { steps, setMaxVisibleStep, detach } = setup();
    steps.getState().play();
    detach();
    setMaxVisibleStep.mockClear();

    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS * 3);
    steps.getState().goToStep(2);

    expect(vi.getTimerCount()).toBe(0);
    expect(setMaxVisibleStep).not.toHaveBeenCalled();
  });

  test('a controller attached while the replay is playing resumes it', () => {
    const { steps, detach } = setup();
    steps.getState().play();
    detach();

    attachStepsController({ setMaxVisibleStep: vi.fn() }, steps);
    vi.advanceTimersByTime(STEP_PLAYBACK_INTERVAL_MS);

    expect(steps.getState().viewedStep).toBe(2);
  });
});
