/**
 * Unit tests of the shell shortcuts: which key presses they recognize, how the window
 * listener runs them, and what the shortcut help lists for the files and the 3D view.
 */
import { describe, expect, test, vi } from 'vitest';

import { FILE_ACTION_DESCRIPTIONS } from './file-actions';
import {
  SHORTCUT_GROUPS,
  attachShellShortcuts,
  matchShellShortcut,
  type ShellKeyPress,
} from './shell-shortcuts';

/** A key press with no modifier unless given. */
function press(key: string, modifiers: Partial<ShellKeyPress> = {}): ShellKeyPress {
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
 * The key press a line of the help describes.
 *
 * @param keys - Keys as the help writes them: modifiers among "Ctrl", "Alt" and "Maj",
 *   then one key, joined by "+" ("Ctrl+Alt+N", "?").
 * @returns The press of that key, in lower case, with those modifiers.
 */
function pressOf(keys: string): ShellKeyPress {
  const parts = keys.split('+');
  return press((parts.at(-1) ?? '').toLowerCase(), {
    ctrlKey: parts.includes('Ctrl'),
    altKey: parts.includes('Alt'),
    shiftKey: parts.includes('Maj'),
  });
}

describe('matchShellShortcut', () => {
  test('recognizes Ctrl+Alt+N, Ctrl+O, Ctrl+S and "?"', () => {
    expect(matchShellShortcut(press('n', { ctrlKey: true, altKey: true }))).toBe(
      'newScene',
    );
    expect(matchShellShortcut(press('N', { metaKey: true, altKey: true }))).toBe(
      'newScene',
    );
    expect(matchShellShortcut(press('o', { ctrlKey: true }))).toBe('open');
    expect(matchShellShortcut(press('s', { metaKey: true }))).toBe('save');
    expect(matchShellShortcut(press('?', { shiftKey: true }))).toBe('help');
  });

  test('ignores near misses', () => {
    expect(matchShellShortcut(press('n', { ctrlKey: true }))).toBeNull();
    expect(matchShellShortcut(press('n', { altKey: true }))).toBeNull();
    expect(matchShellShortcut(press('s'))).toBeNull();
    expect(matchShellShortcut(press('s', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(matchShellShortcut(press('?', { ctrlKey: true }))).toBeNull();
    expect(matchShellShortcut(press('a'))).toBeNull();
  });
});

describe('attachShellShortcuts', () => {
  test('runs a recognized shortcut and cancels the browser action when it was handled', () => {
    const run = vi.fn(() => true);
    const detach = attachShellShortcuts(run);
    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    detach();

    expect(run).toHaveBeenCalledWith('save');
    expect(event.defaultPrevented).toBe(true);
  });

  test('leaves the browser action alone when the action is not available', () => {
    const detach = attachShellShortcuts(() => false);
    const event = new KeyboardEvent('keydown', {
      key: 'o',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    detach();

    expect(event.defaultPrevented).toBe(false);
  });

  test('does not open the help while typing "?" in a text field, and stops when detached', () => {
    const run = vi.fn(() => true);
    const detach = attachShellShortcuts(run);
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    detach();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
    input.remove();

    expect(run).not.toHaveBeenCalled();
  });
});

describe('SHORTCUT_GROUPS', () => {
  test('lists new scene, open and save under "Fichier", in the words of the interface', () => {
    const file = SHORTCUT_GROUPS.find((group) => group.title === 'Fichier');

    expect(file?.entries).toEqual([
      { keys: 'Ctrl+Alt+N', action: 'Nouvelle scène' },
      { keys: 'Ctrl+O', action: 'Ouvrir un fichier .voxstudio' },
      { keys: 'Ctrl+S', action: 'Enregistrer la scène dans un fichier .voxstudio' },
    ]);
  });

  test('lists every shortcut the shell runs, with keys that do trigger it', () => {
    const triggered = (title: string): unknown =>
      SHORTCUT_GROUPS.find((group) => group.title === title)?.entries.map((entry) =>
        matchShellShortcut(pressOf(entry.keys)),
      );

    expect(triggered('Fichier')).toEqual(['newScene', 'open', 'save']);
    expect(triggered('Aide')).toEqual(['help']);
  });

  test('writes the open and save keys as the tooltips of their buttons do', () => {
    const keys = SHORTCUT_GROUPS.flatMap((group) =>
      group.entries.map((entry) => entry.keys),
    );

    expect(keys).toContain(FILE_ACTION_DESCRIPTIONS.open.shortcut);
    expect(keys).toContain(FILE_ACTION_DESCRIPTIONS.save.shortcut);
  });

  test('lists the color picker and the keyboard camera with the 3D view', () => {
    const view = SHORTCUT_GROUPS.find((group) => group.title === 'Vue 3D');

    expect(view?.entries).toEqual(
      expect.arrayContaining([
        {
          keys: 'Alt+clic gauche',
          action: 'Pipette : reprendre la couleur du voxel pointé',
        },
        { keys: '← → ↑ ↓ (vue 3D)', action: 'Tourner autour de la scène' },
        { keys: 'Maj+← → ↑ ↓ (vue 3D)', action: 'Déplacer la vue' },
        { keys: '+, − (vue 3D)', action: 'Zoomer ou dézoomer' },
      ]),
    );
  });

  test('never repeats the same keys within a group: the dialog tells its lines apart by them', () => {
    for (const group of SHORTCUT_GROUPS) {
      const keys = group.entries.map((entry) => entry.keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
