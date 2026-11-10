/**
 * Link between the steps store and what it drives: the step threshold of the viewport,
 * which hides the voxels after the step shown, and the clock of the replay.
 * Exposes `attachStepsController` and the `StepsViewport` it drives. The rules of the
 * replay (where it starts, where it ends) live in `steps-store.ts`; this file only
 * applies the state and calls `tick` on time.
 */
import type { StoreApi } from 'zustand/vanilla';

import { ALL_STEPS_VISIBLE } from '../viewport';

import { STEP_PLAYBACK_INTERVAL_MS, stepsStore, type StepsState } from './steps-store';

/** What the controller needs from the viewport; `ViewportEngine` provides it. */
export interface StepsViewport {
  /**
   * Sets the last build step shown; voxels of a later step are hidden.
   *
   * @param step - Last visible step, or `ALL_STEPS_VISIBLE`.
   */
  setMaxVisibleStep(step: number): void;
}

/**
 * Makes a viewport show the step the replay is positioned on, and makes the replay
 * advance while it is playing.
 *
 * - Threshold: the viewport shows steps 1 to `viewedStep`, at once and after each change.
 *   On the last step every voxel is shown (`ALL_STEPS_VISIBLE`).
 * - Clock: while `playing`, `tick` is called every `STEP_PLAYBACK_INTERVAL_MS` divided by
 *   `playbackSpeed`. A change of speed restarts the wait of the step being shown.
 *
 * Attach one controller per viewport, and only one at a time for a given store: two
 * controllers would make the replay advance twice as fast.
 *
 * @param viewport - Viewport to drive, usually the `ViewportEngine`.
 * @param store - Steps store to follow; the application store by default.
 * @returns A function that detaches the controller: clock stopped, store no longer
 *   followed. The state of the store is left as it is, so a replay in progress resumes
 *   when a controller is attached again.
 */
export function attachStepsController(
  viewport: StepsViewport,
  store: StoreApi<StepsState> = stepsStore,
): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Shows the steps up to the one the replay is positioned on. */
  const applyThreshold = ({ viewedStep, stepCount }: StepsState): void => {
    viewport.setMaxVisibleStep(viewedStep >= stepCount ? ALL_STEPS_VISIBLE : viewedStep);
  };

  const stopClock = (): void => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };

  /** Starts, restarts or stops the clock to match the replay state. */
  const applyClock = ({ playing, playbackSpeed }: StepsState): void => {
    stopClock();
    if (!playing) return;
    timer = setInterval(() => {
      store.getState().tick();
    }, STEP_PLAYBACK_INTERVAL_MS / playbackSpeed);
  };

  applyThreshold(store.getState());
  applyClock(store.getState());

  const unsubscribe = store.subscribe((state, previous) => {
    if (
      state.viewedStep !== previous.viewedStep ||
      state.stepCount !== previous.stepCount
    ) {
      applyThreshold(state);
    }
    if (
      state.playing !== previous.playing ||
      state.playbackSpeed !== previous.playbackSpeed
    ) {
      applyClock(state);
    }
  });

  return () => {
    unsubscribe();
    stopClock();
  };
}
