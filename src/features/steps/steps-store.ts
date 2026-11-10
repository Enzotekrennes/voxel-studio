/**
 * Build steps of the scene being edited: the step new voxels are given, the number of
 * steps, the step the replay is positioned on and whether the replay is playing.
 * Exposes the application store (`stepsStore`), its React hook (`useStepsStore`),
 * `createStepsStore` for isolated instances in tests, the playback constants and the
 * codes of the editing locks it sets.
 *
 * The store follows the session of the editing store: opening a scene loads its step
 * counters, closing it resets them. It locks editing (see `EditLock` in the editing
 * feature) while the replay is playing or positioned before the last step: in this
 * version, a scene is only edited on its last step.
 *
 * Steps are not part of the undo history: undoing a command removes its voxels but never
 * removes a step, so a step created by mistake stays, possibly empty. This keeps undo a
 * pure matter of voxels (one difference per command) and the step numbers stable.
 *
 * The store holds no timer and no renderer: `steps-controller.ts` drives the replay
 * clock and the step threshold of the viewport.
 */
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { editingStore, type EditLock, type EditingState } from '../editing';
import { FIRST_STEP, MAX_STEP, setSceneSteps, type Scene } from '../scene';

import { countVoxelsByStep } from './step-counts';

/**
 * Time each step stays on screen during the replay at speed 1, in milliseconds. Half a
 * second matches the pace of the Blender animation the export feeds (12 frames per step
 * at 24 frames per second), so the replay previews the final timing.
 */
export const STEP_PLAYBACK_INTERVAL_MS = 500;

/** Replay speeds offered by the timeline, as multiples of the normal pace. */
export const PLAYBACK_SPEEDS = [0.5, 1, 2] as const;

/** A replay speed: half, normal or double pace. */
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** Code of the editing lock set while the replay is playing. */
export const EDIT_LOCK_PLAYBACK = 'steps/playback';

/** Code of the editing lock set while the replay is positioned before the last step. */
export const EDIT_LOCK_EARLIER_STEP = 'steps/earlier-step';

const PLAYBACK_LOCK: EditLock = {
  code: EDIT_LOCK_PLAYBACK,
  reason: 'The replay is playing: stop it to edit the scene.',
};

const EARLIER_STEP_LOCK: EditLock = {
  code: EDIT_LOCK_EARLIER_STEP,
  reason: 'The replay shows an earlier step: go back to the last step to edit the scene.',
};

/** Why `nextStep` created no step. */
export type NextStepRefusal =
  /** No scene is open. */
  | 'no-scene'
  /** A tool gesture is in progress; it must end first. */
  | 'gesture-in-progress'
  /** Editing is locked: the replay is playing or positioned before the last step. */
  | 'editing-locked'
  /** The current step holds no voxel yet. */
  | 'current-step-empty'
  /** The scene already has 65535 steps, the most a voxel can store. */
  | 'step-limit';

/** Outcome of `nextStep`. */
export type NextStepResult =
  | {
      readonly ok: true;
      /** Number of the step just created, now the current step. */
      readonly step: number;
    }
  | { readonly ok: false; readonly reason: NextStepRefusal };

/** State and actions of the steps store. */
export interface StepsState {
  /**
   * Step given to the voxels placed now, 1 to `stepCount`. Mirror of `scene.currentStep`,
   * which the tools read; 1 when no scene is open.
   */
  readonly currentStep: number;
  /** Number of build steps of the scene, 1 to 65535; 1 when no scene is open. */
  readonly stepCount: number;
  /**
   * Step the replay is positioned on, 1 to `stepCount`: the viewport shows the voxels of
   * steps 1 to `viewedStep`. Equal to `stepCount` outside a replay, and editing is only
   * allowed then.
   */
  readonly viewedStep: number;
  /** Whether the replay is advancing by itself. */
  readonly playing: boolean;
  /** Speed of the replay; kept when another scene is opened. */
  readonly playbackSpeed: PlaybackSpeed;

  /**
   * Creates the step after the last one and makes it the current step: voxels placed
   * from now on carry it.
   *
   * Refused when the current step is empty. Each step becomes one beat of the Blender
   * animation, so an empty step would be a dead beat, and pressing the shortcut twice by
   * accident would otherwise shift every later step. Empty steps can still appear when
   * the voxels of a step are removed or undone afterwards; they are kept.
   *
   * @returns The new step number, or the reason why no step was created. Nothing changes
   *   when refused.
   * @remarks Writes `currentStep` and `stepCount` of the scene. Not recorded in the undo
   *   history.
   */
  nextStep(): NextStepResult;

  /**
   * Positions the replay on a step: the viewport shows steps 1 to `step`. Pauses the
   * replay if it was playing. Going to the last step allows editing again.
   *
   * @param step - Step to show, an integer from 1 to `stepCount`.
   * @returns `true` when the replay was positioned; `false` when no scene is open or a
   *   tool gesture is in progress.
   * @throws RangeError when `step` is not an integer from 1 to `stepCount`; nothing
   *   changes.
   * @remarks Locks editing unless `step` is the last step.
   */
  goToStep(step: number): boolean;

  /**
   * Starts the replay: from the step shown, or from step 1 when the last step is shown.
   * The steps then appear one after the other (see `tick`) up to the last one.
   *
   * @returns `true` when the replay is playing; `false` when no scene is open, a tool
   *   gesture is in progress or the scene has a single step.
   * @remarks Locks editing until the replay reaches the last step or is stopped.
   */
  play(): boolean;

  /** Suspends the replay on the step shown. Editing stays locked unless it is the last step. */
  pause(): void;

  /**
   * Ends the replay and shows the last step again, which allows editing. Does nothing
   * during a tool gesture (the last step is then already shown).
   */
  stop(): void;

  /**
   * Advances the replay by one step. Called at a fixed interval by the steps controller
   * while `playing`; exposed so the replay can be driven without a real clock.
   *
   * @remarks Does nothing when not playing. Reaching the last step ends the replay and
   *   unlocks editing.
   */
  tick(): void;

  /**
   * Selects the speed of the replay.
   *
   * @param speed - One of `PLAYBACK_SPEEDS`.
   */
  setPlaybackSpeed(speed: PlaybackSpeed): void;
}

/** Tells whether an editing lock was set by this store. */
function isStepsLock(lock: EditLock): boolean {
  return lock.code === EDIT_LOCK_PLAYBACK || lock.code === EDIT_LOCK_EARLIER_STEP;
}

/**
 * Creates an independent steps store bound to an editing store. The application uses the
 * shared {@link stepsStore}; tests create their own.
 *
 * @param editing - Editing store whose session the steps follow and whose editing lock
 *   they set; the application store by default. If its scene is opened with step
 *   counters, they must be valid (see `setSceneSteps` of the scene model).
 * @returns The store, loaded with the steps of the scene currently open, if any.
 * @remarks Subscribes to `editing` for the lifetime of the store.
 */
export function createStepsStore(
  editing: StoreApi<EditingState> = editingStore,
): StoreApi<StepsState> {
  const store = createStore<StepsState>()((set, get) => {
    /** Scene being edited, or `null` when none is open. */
    const openScene = (): Scene | null => editing.getState().session?.scene ?? null;

    /**
     * Brings the editing lock in line with the replay. A lock set by another feature is
     * left in place: it already refuses editing.
     */
    const syncEditLock = (): void => {
      const { playing, viewedStep, stepCount } = get();
      const wanted = playing
        ? PLAYBACK_LOCK
        : viewedStep < stepCount
          ? EARLIER_STEP_LOCK
          : null;
      const current = editing.getState().editLock;
      if (current !== null && !isStepsLock(current)) return;
      if (current !== wanted) editing.getState().setEditLock(wanted);
    };

    /** Whether the replay may move: a scene is open and no tool gesture is in progress. */
    const canReplay = (): boolean =>
      openScene() !== null && !editing.getState().strokeActive;

    return {
      currentStep: FIRST_STEP,
      stepCount: 1,
      viewedStep: FIRST_STEP,
      playing: false,
      playbackSpeed: 1,

      nextStep() {
        const scene = openScene();
        if (scene === null) return { ok: false, reason: 'no-scene' };
        if (editing.getState().strokeActive) {
          return { ok: false, reason: 'gesture-in-progress' };
        }
        if (editing.getState().editLock !== null) {
          return { ok: false, reason: 'editing-locked' };
        }
        const { currentStep, stepCount } = get();
        if (stepCount >= MAX_STEP) return { ok: false, reason: 'step-limit' };
        if (countVoxelsByStep(scene.grid, stepCount)[currentStep] === 0) {
          return { ok: false, reason: 'current-step-empty' };
        }

        const step = stepCount + 1;
        setSceneSteps(scene, step, step);
        set({ currentStep: step, stepCount: step, viewedStep: step });
        return { ok: true, step };
      },

      goToStep(step) {
        const { stepCount } = get();
        if (!Number.isInteger(step) || step < FIRST_STEP || step > stepCount) {
          throw new RangeError(
            `Invalid step ${String(step)}: expected an integer from ${String(FIRST_STEP)} to ${String(stepCount)}.`,
          );
        }
        if (!canReplay()) return false;
        set({ viewedStep: step, playing: false });
        syncEditLock();
        return true;
      },

      play() {
        const { viewedStep, stepCount } = get();
        // A single step has nothing to replay.
        if (!canReplay() || stepCount === FIRST_STEP) return false;
        set({
          viewedStep: viewedStep === stepCount ? FIRST_STEP : viewedStep,
          playing: true,
        });
        syncEditLock();
        return true;
      },

      pause() {
        if (!get().playing) return;
        set({ playing: false });
        syncEditLock();
      },

      stop() {
        if (editing.getState().strokeActive) return;
        set((state) => ({ viewedStep: state.stepCount, playing: false }));
        syncEditLock();
      },

      tick() {
        const { playing, viewedStep, stepCount } = get();
        if (!playing) return;
        const next = Math.min(viewedStep + 1, stepCount);
        set({ viewedStep: next, playing: next < stepCount });
        syncEditLock();
      },

      setPlaybackSpeed(speed) {
        set({ playbackSpeed: speed });
      },
    };
  });

  /** Loads the step counters of the scene being edited, with the replay at rest. */
  const loadSession = (): void => {
    const scene = editing.getState().session?.scene;
    const currentStep = scene?.currentStep ?? FIRST_STEP;
    const stepCount = scene?.stepCount ?? 1;
    store.setState({ currentStep, stepCount, viewedStep: stepCount, playing: false });
    const lock = editing.getState().editLock;
    if (lock !== null && isStepsLock(lock)) editing.getState().setEditLock(null);
  };

  loadSession();
  editing.subscribe((state, previous) => {
    if (state.session !== previous.session) loadSession();
  });
  return store;
}

/** Steps store of the application. Non-React code reads and subscribes to it directly. */
export const stepsStore = createStepsStore();

/**
 * Reads a part of the application steps store from a React component, and renders the
 * component again when that part changes.
 *
 * @param selector - Picks the value the component needs, for example
 *   `(state) => state.viewedStep`. Return a stored value or a primitive, not a new
 *   object, so the component only renders when it changes.
 * @returns The selected value.
 */
export function useStepsStore<T>(selector: (state: StepsState) => T): T {
  return useStore(stepsStore, selector);
}
