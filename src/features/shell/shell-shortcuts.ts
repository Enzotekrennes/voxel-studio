/**
 * Keyboard shortcuts owned by the editor shell (new scene, open, save, shortcut help)
 * and the list of every shortcut shown in the "Raccourcis" dialog.
 * Exposes `matchShellShortcut`, `attachShellShortcuts` and `SHORTCUT_GROUPS`. Tool,
 * undo and redo shortcuts and the color picker (Alt + click) are run by the editing
 * feature, the "next step" shortcut by the steps feature, the keys of the step strip by
 * the timeline and the camera keys by the viewport, not here.
 */
import { isTypingTarget } from '../editing';

/** An action of the shell triggered from the keyboard. */
export type ShellShortcut = 'newScene' | 'open' | 'save' | 'help';

/** The part of a keyboard event that identifies a shortcut. */
export interface ShellKeyPress {
  /** Character or key name, as in `KeyboardEvent.key`. */
  readonly key: string;
  readonly ctrlKey: boolean;
  /** Command key on macOS; accepted in place of Ctrl. */
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * Identifies the shell shortcut of a key press.
 *
 * @param press - Key and modifiers pressed.
 * @returns `newScene` for Ctrl+Alt+N, `open` for Ctrl+O, `save` for Ctrl+S, `help` for
 *   "?" (whatever modifier the keyboard layout needs to type it, but without Ctrl or
 *   Alt); `null` otherwise. Command replaces Ctrl on macOS; letters match in any case.
 */
export function matchShellShortcut(press: ShellKeyPress): ShellShortcut | null {
  const key = press.key.toLowerCase();
  const command = press.ctrlKey || press.metaKey;
  if (command && press.altKey && !press.shiftKey && key === 'n') return 'newScene';
  if (command && !press.altKey && !press.shiftKey) {
    if (key === 'o') return 'open';
    if (key === 's') return 'save';
  }
  if (!command && !press.altKey && press.key === '?') return 'help';
  return null;
}

/**
 * Listens to key presses on the window and runs the shell shortcuts.
 *
 * @param run - Runs a recognized shortcut; returns `false` when the action is not
 *   available, so that the browser keeps its own behavior for that key (Ctrl+S, Ctrl+O).
 * @returns A function that stops listening.
 * @remarks Key presses typed in a text field are ignored, except Ctrl/Command shortcuts.
 */
export function attachShellShortcuts(
  run: (shortcut: ShellShortcut) => boolean,
): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    const shortcut = matchShellShortcut(event);
    if (shortcut === null) return;
    if (shortcut === 'help' && isTypingTarget(event.target)) return;
    if (run(shortcut)) event.preventDefault();
  };
  window.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
  };
}

/** One line of the shortcut help. */
export interface ShortcutEntry {
  /** Keys or mouse gesture, in French ("Ctrl+Z", "Clic droit glissé"). */
  readonly keys: string;
  /** What it does, in French. */
  readonly action: string;
}

/** A titled group of the shortcut help. */
export interface ShortcutGroup {
  readonly title: string;
  readonly entries: readonly ShortcutEntry[];
}

/**
 * Every shortcut of the editor, as listed in the "Raccourcis" dialog. Features that add
 * shortcuts (steps, timeline, shape tools) add their lines here. A context in
 * parentheses after the keys ("frise", "vue 3D") names the part of the interface that
 * must have the keyboard focus. Within a group, `keys` is unique: the dialog identifies
 * its lines by it.
 */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Outils',
    entries: [
      { keys: 'A', action: 'Ajouter des voxels' },
      { keys: 'E', action: 'Supprimer des voxels' },
      { keys: 'P', action: 'Peindre des voxels' },
      { keys: 'B', action: 'Boîte : glisser pour créer un pavé plein' },
      { keys: 'R', action: 'Remplissage : repeindre une zone contiguë de même couleur' },
      { keys: 'S', action: "Activer ou couper la symétrie sur l'axe X" },
      { keys: 'Échap', action: 'Annuler la boîte en cours de glisser' },
    ],
  },
  {
    title: 'Fichier',
    entries: [
      { keys: 'Ctrl+Alt+N', action: 'Nouvelle scène' },
      { keys: 'Ctrl+O', action: 'Ouvrir un fichier .voxstudio' },
      { keys: 'Ctrl+S', action: 'Enregistrer la scène dans un fichier .voxstudio' },
    ],
  },
  {
    title: 'Édition',
    entries: [
      { keys: 'Ctrl+Z', action: 'Annuler' },
      { keys: 'Ctrl+Y ou Ctrl+Maj+Z', action: 'Rétablir' },
    ],
  },
  {
    title: 'Vue 3D',
    entries: [
      { keys: 'Clic gauche', action: "Utiliser l'outil actif (glisser pour enchaîner)" },
      {
        keys: 'Alt+clic gauche',
        action: 'Pipette : reprendre la couleur du voxel pointé',
      },
      { keys: 'Clic droit glissé', action: 'Tourner autour de la scène' },
      { keys: 'Clic milieu ou Maj+clic droit glissé', action: 'Déplacer la vue' },
      { keys: 'Molette', action: 'Zoomer' },
      { keys: '← → ↑ ↓ (vue 3D)', action: 'Tourner autour de la scène' },
      { keys: 'Maj+← → ↑ ↓ (vue 3D)', action: 'Déplacer la vue' },
      { keys: '+, − (vue 3D)', action: 'Zoomer ou dézoomer' },
    ],
  },
  {
    title: 'Étapes',
    entries: [
      { keys: 'N', action: "Passer à l'étape suivante (nouvelle étape)" },
      { keys: 'Espace (frise)', action: 'Lire ou mettre en pause la relecture' },
      { keys: '← → (frise)', action: "Afficher l'étape précédente ou suivante" },
      { keys: 'Début, Fin (frise)', action: 'Afficher la première ou la dernière étape' },
    ],
  },
  {
    title: 'Aide',
    entries: [{ keys: '?', action: 'Afficher les raccourcis' }],
  },
];
