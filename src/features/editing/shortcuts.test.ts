/**
 * Unit tests of the editing shortcuts: which key presses are shortcuts, their effect on
 * the editing store when listened to, and the tool and symmetry keys refused while
 * editing is locked.
 */
import { describe, expect, test } from 'vitest';

import { createCommand, createScene } from '../scene';

import { createEditingStore } from './editing-store';
import { attachEditingShortcuts, matchEditingShortcut, type KeyPress } from './shortcuts';

/**
 * Describes a key press, without modifier unless stated.
 *
 * @param key - Character or key name.
 * @param modifiers - Modifiers held down.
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

describe('recognizing shortcuts', () => {
  test('Ctrl+Z undoes; Ctrl+Shift+Z and Ctrl+Y redo', () => {
    expect(matchEditingShortcut(press('z', { ctrlKey: true }))).toEqual({ kind: 'undo' });
    expect(matchEditingShortcut(press('Z', { ctrlKey: true, shiftKey: true }))).toEqual({
      kind: 'redo',
    });
    expect(matchEditingShortcut(press('y', { ctrlKey: true }))).toEqual({ kind: 'redo' });
  });

  test('Command replaces Ctrl', () => {
    expect(matchEditingShortcut(press('z', { metaKey: true }))).toEqual({ kind: 'undo' });
  });

  test.each([
    ['a', 'add'],
    ['E', 'remove'],
    ['p', 'paint'],
    ['b', 'box'],
    ['B', 'box'],
    ['r', 'fill'],
  ] as const)('%s alone selects the tool %s', (key, tool) => {
    expect(matchEditingShortcut(press(key))).toEqual({ kind: 'tool', tool });
  });

  test('S alone toggles the symmetry on the x axis', () => {
    expect(matchEditingShortcut(press('s'))).toEqual({ kind: 'symmetry', axis: 'x' });
    expect(matchEditingShortcut(press('S'))).toEqual({ kind: 'symmetry', axis: 'x' });
    // Ctrl+S saves the scene: it belongs to another feature.
    expect(matchEditingShortcut(press('s', { ctrlKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('s', { shiftKey: true }))).toBeNull();
  });

  test('other keys and other modifier combinations are not shortcuts', () => {
    expect(matchEditingShortcut(press('z'))).toBeNull();
    expect(matchEditingShortcut(press('x'))).toBeNull();
    expect(matchEditingShortcut(press('b', { ctrlKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('r', { shiftKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('a', { ctrlKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('a', { shiftKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('z', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchEditingShortcut(press('toString'))).toBeNull();
  });
});

describe('listening to the keyboard', () => {
  /**
   * Creates a store with one executed command, listened to on a new element.
   *
   * @returns The store, the grid, the element to send keys to and the detach function.
   */
  function listeningStore() {
    const store = createEditingStore();
    const scene = createScene({ x: 8, y: 8, z: 8 });
    store.getState().openScene(scene);
    store
      .getState()
      .execute(createCommand(scene.grid, [{ x: 0, y: 0, z: 0, color: 1, step: 1 }]));
    const element = document.createElement('div');
    document.body.append(element);
    const detach = attachEditingShortcuts(element, store);
    return { store, grid: scene.grid, element, detach };
  }

  test('undo and redo keys act on the store and cancel the browser default', () => {
    const { grid, element } = listeningStore();

    const undo = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      cancelable: true,
    });
    element.dispatchEvent(undo);
    expect(grid.voxelCount).toBe(0);
    expect(undo.defaultPrevented).toBe(true);

    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }));
    expect(grid.voxelCount).toBe(1);

    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, shiftKey: true }),
    );
    expect(grid.voxelCount).toBe(1);
  });

  test('tool keys select the tool', () => {
    const { store, element } = listeningStore();

    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }));
    expect(store.getState().activeTool).toBe('remove');
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
    expect(store.getState().activeTool).toBe('paint');
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(store.getState().activeTool).toBe('add');
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    expect(store.getState().activeTool).toBe('box');
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    expect(store.getState().activeTool).toBe('fill');
  });

  test('the symmetry key turns the x mirror on, then off', () => {
    const { store, element } = listeningStore();

    element.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    expect(store.getState().symmetry).toEqual({ x: true, y: false, z: false });
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    expect(store.getState().symmetry).toEqual({ x: false, y: false, z: false });
  });

  test('while editing is locked, tool and symmetry keys change nothing and are reported', () => {
    const { store, element } = listeningStore();
    store.getState().setActiveTool('paint');
    store.getState().setEditLock({ code: 'test/locked', reason: 'Locked by the test.' });

    for (const key of ['a', 'e', 'b', 'r', 's']) {
      element.dispatchEvent(new KeyboardEvent('keydown', { key }));
    }

    expect(store.getState().activeTool).toBe('paint');
    expect(store.getState().symmetry).toEqual({ x: false, y: false, z: false });
    expect(store.getState().refusedEditCount).toBe(5);

    store.getState().setEditLock(null);
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    expect(store.getState().activeTool).toBe('box');
  });

  test('keys typed in a text field are left alone', () => {
    const { store, grid, element } = listeningStore();
    const input = document.createElement('input');
    element.append(input);

    const typed = new KeyboardEvent('keydown', {
      key: 'e',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(typed);
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );

    expect(store.getState().activeTool).toBe('add');
    expect(grid.voxelCount).toBe(1);
    expect(typed.defaultPrevented).toBe(false);
  });

  test('an unrecognized key keeps its default action', () => {
    const { element } = listeningStore();
    const event = new KeyboardEvent('keydown', { key: 'x', cancelable: true });

    element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  test('detaching stops the shortcuts', () => {
    const { store, element, detach } = listeningStore();

    detach();
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));

    expect(store.getState().activeTool).toBe('add');
  });
});
