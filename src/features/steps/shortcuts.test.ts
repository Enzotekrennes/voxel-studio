/**
 * Unit tests of the steps shortcut: which key press asks for the next step, and the
 * listener that runs it on the store and reports the outcome.
 */
import { describe, expect, test, vi } from 'vitest';

import { createEditingStore, type KeyPress } from '../editing';
import { createScene } from '../scene';

import { attachStepsShortcuts, matchStepsShortcut } from './shortcuts';
import { createStepsStore, type NextStepResult } from './steps-store';

/**
 * Builds a key press without modifier unless stated.
 *
 * @param key - Key name, as in `KeyboardEvent.key`.
 * @param modifiers - Modifiers held.
 * @returns The key press.
 */
function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...modifiers,
  };
}

/**
 * Opens a scene holding one voxel on step 1 and listens to the shortcuts on a new
 * element.
 *
 * @returns The steps store, the element to send keys to and the recorded outcomes.
 */
function setup(): {
  steps: ReturnType<typeof createStepsStore>;
  target: HTMLElement;
  outcomes: NextStepResult[];
  detach: () => void;
} {
  const editing = createEditingStore();
  const steps = createStepsStore(editing);
  const scene = createScene({ x: 8, y: 8, z: 8 });
  scene.grid.setVoxel(0, 0, 0, 1, 1);
  editing.getState().openScene(scene);
  const target = document.createElement('div');
  const outcomes: NextStepResult[] = [];
  const detach = attachStepsShortcuts(
    (result) => {
      outcomes.push(result);
    },
    target,
    steps,
  );
  return { steps, target, outcomes, detach };
}

describe('matching', () => {
  test('N asks for the next step, in either case', () => {
    expect(matchStepsShortcut(press('n'))).toEqual({ kind: 'next-step' });
    expect(matchStepsShortcut(press('N'))).toEqual({ kind: 'next-step' });
  });

  test.each([
    ['Ctrl+N', press('n', { ctrlKey: true })],
    ['Ctrl+Alt+N (new scene)', press('n', { ctrlKey: true, altKey: true })],
    ['Command+N', press('n', { metaKey: true })],
    ['Shift+N', press('N', { shiftKey: true })],
    ['another letter', press('m')],
  ])('%s is not a steps shortcut', (_, keyPress) => {
    expect(matchStepsShortcut(keyPress)).toBeNull();
  });
});

describe('listener', () => {
  test('N creates the next step and reports it', () => {
    const { steps, target, outcomes } = setup();
    const event = new KeyboardEvent('keydown', { key: 'n', cancelable: true });

    target.dispatchEvent(event);

    expect(steps.getState().stepCount).toBe(2);
    expect(outcomes).toEqual([{ ok: true, step: 2 }]);
    expect(event.defaultPrevented).toBe(true);
  });

  test('a refusal is reported with its reason', () => {
    const { steps, target, outcomes } = setup();

    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));

    expect(steps.getState().stepCount).toBe(2);
    expect(outcomes[1]).toEqual({ ok: false, reason: 'current-step-empty' });
  });

  test('a key held down creates a single step', () => {
    const { target, outcomes } = setup();

    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', repeat: true }));

    expect(outcomes).toHaveLength(1);
  });

  test('N typed in a text field creates no step', () => {
    const { steps, target } = setup();
    const input = document.createElement('input');
    target.append(input);
    const spy = vi.spyOn(steps.getState(), 'nextStep');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));

    expect(spy).not.toHaveBeenCalled();
    expect(steps.getState().stepCount).toBe(1);
  });

  test('nothing happens once detached', () => {
    const { steps, target, outcomes, detach } = setup();
    detach();

    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));

    expect(steps.getState().stepCount).toBe(1);
    expect(outcomes).toEqual([]);
  });
});
