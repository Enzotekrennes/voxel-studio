/**
 * Keyboard shortcuts of the editing state: undo, redo, tool selection and the symmetry
 * toggle.
 * Exposes `matchEditingShortcut` (which shortcut a key press is),
 * `attachEditingShortcuts` (listens to key presses and runs them on the editing store)
 * and `isTypingTarget`, shared with the shortcuts of the other features.
 * Shortcuts of other features (steps, files) are not handled here.
 */
import type { StoreApi } from 'zustand/vanilla';

import { editingStore, type EditingState } from './editing-store';
import type { SymmetryAxis } from './symmetry';
import type { ToolId } from './tools';

/**
 * Key of each tool, from the toolbar of the design: Ajouter, Effacer (supprimer),
 * Peindre, Boîte, Remplissage.
 */
const TOOL_KEYS: Readonly<Record<string, ToolId>> = {
  a: 'add',
  e: 'remove',
  p: 'paint',
  b: 'box',
  r: 'fill',
};

/** Key of the symmetry toggle, from the toolbar of the design. */
const SYMMETRY_KEY = 's';

/**
 * Axis the symmetry key toggles: the left-right mirror, the one most models use. The
 * other axes are reached from the symmetry menu of the interface.
 */
const SYMMETRY_KEY_AXIS: SymmetryAxis = 'x';

/** An action of the editing state triggered from the keyboard. */
export type EditingShortcut =
  | { readonly kind: 'undo' }
  | { readonly kind: 'redo' }
  | { readonly kind: 'tool'; readonly tool: ToolId }
  | { readonly kind: 'symmetry'; readonly axis: SymmetryAxis };

/** The part of a keyboard event that identifies a shortcut. */
export interface KeyPress {
  /** Character or key name, as in `KeyboardEvent.key`. */
  readonly key: string;
  readonly ctrlKey: boolean;
  /** Command key on macOS; accepted in place of Ctrl. */
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Identifies the editing shortcut of a key press.
 *
 * @param press - Key and modifiers pressed.
 * @returns Undo for Ctrl+Z; redo for Ctrl+Shift+Z or Ctrl+Y; a tool for A (add),
 *   E (remove), P (paint), B (box) or R (fill) without modifier; the toggle of the
 *   symmetry on the x axis for S without modifier; `null` for anything else. Letters
 *   match in either case, and Command replaces Ctrl on macOS.
 */
export function matchEditingShortcut(press: KeyPress): EditingShortcut | null {
  const key = press.key.toLowerCase();
  if (press.altKey) return null;

  if (press.ctrlKey || press.metaKey) {
    if (key === 'z') return { kind: press.shiftKey ? 'redo' : 'undo' };
    if (key === 'y' && !press.shiftKey) return { kind: 'redo' };
    return null;
  }

  if (press.shiftKey) return null;
  if (key === SYMMETRY_KEY) return { kind: 'symmetry', axis: SYMMETRY_KEY_AXIS };
  // Object.hasOwn: a key named like an Object.prototype member must not match.
  const tool = Object.hasOwn(TOOL_KEYS, key) ? TOOL_KEYS[key] : undefined;
  return tool === undefined ? null : { kind: 'tool', tool };
}

/**
 * Tells whether a key press is being typed into a text field, where single-key shortcuts
 * must not fire.
 *
 * @param target - Target of the keyboard event.
 * @returns `true` for an input, a text area, a select or an editable element.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

/**
 * Listens to key presses and runs the editing shortcuts on the store.
 *
 * @param target - Where to listen; the window by default, so shortcuts work wherever the
 *   focus is.
 * @param store - Editing store to act on; the application store by default.
 * @returns A function that stops listening.
 * @remarks A recognized shortcut cancels the default action of the key (the browser's own
 *   undo, for instance). Key presses made in a text field are ignored. While the store
 *   has an editing lock, the tool and symmetry keys change nothing and are reported
 *   through `notifyEditRefused`, like a click with a tool: the tools are disabled then.
 */
export function attachEditingShortcuts(
  target: Window | HTMLElement = window,
  store: StoreApi<EditingState> = editingStore,
): () => void {
  const onKeyDown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || isTypingTarget(event.target)) return;
    const shortcut = matchEditingShortcut(event);
    if (shortcut === null) return;
    event.preventDefault();
    const state = store.getState();
    if (shortcut.kind === 'undo') state.undo();
    else if (shortcut.kind === 'redo') state.redo();
    else if (state.editLock !== null) state.notifyEditRefused();
    else if (shortcut.kind === 'tool') state.setActiveTool(shortcut.tool);
    else state.toggleSymmetryAxis(shortcut.axis);
  };
  target.addEventListener('keydown', onKeyDown);
  return () => {
    target.removeEventListener('keydown', onKeyDown);
  };
}
