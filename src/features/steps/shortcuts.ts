/**
 * Keyboard shortcut of the steps: N creates the next step.
 * Exposes `matchStepsShortcut` (which shortcut a key press is) and `attachStepsShortcuts`
 * (listens to key presses and runs them on the steps store). Play and pause on Space
 * only apply while the timeline has the focus, so the timeline component handles them
 * itself. Editing shortcuts (tools, undo) are in the editing feature.
 */
import type { StoreApi } from 'zustand/vanilla';

import { isTypingTarget, type KeyPress } from '../editing';

import { stepsStore, type NextStepResult, type StepsState } from './steps-store';

/** Key of the "next step" action, from the timeline of the design. */
const NEXT_STEP_KEY = 'n';

/** An action of the steps triggered from the keyboard. */
export interface StepsShortcut {
  readonly kind: 'next-step';
}

/**
 * Identifies the steps shortcut of a key press.
 *
 * @param press - Key and modifiers pressed.
 * @returns Next step for N, in either case, without any modifier (Ctrl+Alt+N creates a
 *   scene and Ctrl+N belongs to the browser); `null` for anything else.
 */
export function matchStepsShortcut(press: KeyPress): StepsShortcut | null {
  if (press.ctrlKey || press.metaKey || press.altKey || press.shiftKey) return null;
  return press.key.toLowerCase() === NEXT_STEP_KEY ? { kind: 'next-step' } : null;
}

/**
 * Listens to key presses and runs the steps shortcuts on the store.
 *
 * @param onNextStep - Called with the outcome of each "next step" request made from the
 *   keyboard, so the interface can announce the new step or say why none was created.
 * @param target - Where to listen; the window by default, so the shortcut works wherever
 *   the focus is.
 * @param store - Steps store to act on; the application store by default.
 * @returns A function that stops listening.
 * @remarks A recognized shortcut cancels the default action of the key. Key presses made
 *   in a text field are ignored, as are the repeats of a key held down: one press
 *   creates one step.
 */
export function attachStepsShortcuts(
  onNextStep?: (result: NextStepResult) => void,
  target: Window | HTMLElement = window,
  store: StoreApi<StepsState> = stepsStore,
): () => void {
  const onKeyDown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || isTypingTarget(event.target)) return;
    if (matchStepsShortcut(event) === null) return;
    event.preventDefault();
    if (event.repeat) return;
    onNextStep?.(store.getState().nextStep());
  };
  target.addEventListener('keydown', onKeyDown);
  return () => {
    target.removeEventListener('keydown', onKeyDown);
  };
}
