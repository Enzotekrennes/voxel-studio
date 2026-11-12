---
title: Keyboard shortcuts
description: Every keyboard shortcut and mouse gesture of the editor, as listed in its "Raccourcis" dialog.
---

In the editor, press `?` or click the keyboard button of the top bar to open the
"Raccourcis" dialog. The tables below follow its groups. The second column gives the keys
as the dialog writes them, in French.

- Letters work in upper and lower case.
- On macOS, Command replaces Ctrl.
- Keys are ignored while you type in a text field, except the three shortcuts of the
  "Fichier" group.
- "3D view" and "timeline" mean that this part of the editor must have the keyboard
  focus.

## Tools ("Outils")

| Keys  | In the dialog | Action                                               |
| ----- | ------------- | ---------------------------------------------------- |
| `A`   | A             | Ajouter: add voxels                                  |
| `E`   | E             | Supprimer: remove voxels                             |
| `P`   | P             | Peindre: paint voxels                                |
| `B`   | B             | Boîte: drag to create a solid block                  |
| `R`   | R             | Remplissage: repaint a connected region of one color |
| `S`   | S             | Turn the symmetry on the X axis on or off            |
| `Esc` | Échap         | Cancel the box being dragged                         |

## File ("Fichier")

| Keys         | In the dialog | Action                                             |
| ------------ | ------------- | -------------------------------------------------- |
| `Ctrl+Alt+N` | Ctrl+Alt+N    | Nouvelle scène: open the dialog of a new scene     |
| `Ctrl+O`     | Ctrl+O        | Ouvrir: open a `.voxstudio` file                   |
| `Ctrl+S`     | Ctrl+S        | Enregistrer: save the scene in a `.voxstudio` file |

## Editing ("Édition")

| Keys                       | In the dialog        | Action          |
| -------------------------- | -------------------- | --------------- |
| `Ctrl+Z`                   | Ctrl+Z               | Annuler (undo)  |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Ctrl+Y ou Ctrl+Maj+Z | Rétablir (redo) |

## 3D view ("Vue 3D")

| Keys or gesture                                    | In the dialog                        | Action                                            |
| -------------------------------------------------- | ------------------------------------ | ------------------------------------------------- |
| Left click                                         | Clic gauche                          | Use the active tool; drag to chain                |
| `Alt` + left click                                 | Alt+clic gauche                      | Color picker: take the color of the pointed voxel |
| Right button drag                                  | Clic droit glissé                    | Turn around the scene                             |
| Middle button drag, or `Shift` + right button drag | Clic milieu ou Maj+clic droit glissé | Slide the view                                    |
| Wheel                                              | Molette                              | Zoom                                              |
| `←` `→` `↑` `↓` (3D view)                          | ← → ↑ ↓ (vue 3D)                     | Turn around the scene                             |
| `Shift` + `←` `→` `↑` `↓` (3D view)                | Maj+← → ↑ ↓ (vue 3D)                 | Slide the view                                    |
| `+`, `−` (3D view)                                 | +, − (vue 3D)                        | Zoom in or out                                    |

## Steps ("Étapes")

| Keys                     | In the dialog      | Action                             |
| ------------------------ | ------------------ | ---------------------------------- |
| `N`                      | N                  | Go to the next step (new step)     |
| `Space` (timeline)       | Espace (frise)     | Play or pause the replay           |
| `←` `→` (timeline)       | ← → (frise)        | Show the previous or the next step |
| `Home`, `End` (timeline) | Début, Fin (frise) | Show the first or the last step    |

## Help ("Aide")

| Keys | In the dialog | Action             |
| ---- | ------------- | ------------------ |
| `?`  | ?             | Show the shortcuts |

## Moving with the keyboard

`Tab` goes through the top bar, the tool column, the 3D view, the palette and the
timeline, in that order. The first stop is a link, "Aller au viewport", that jumps
straight to the 3D view.

| Where       | Keys                    | Action                                |
| ----------- | ----------------------- | ------------------------------------- |
| Tool column | `↑` `↓`                 | Move between the tools                |
| Palette     | `←` `→` `↑` `↓`         | Move between the colors               |
| Palette     | `Home`, `End`           | Go to the start or the end of the row |
| Palette     | `Ctrl+Home`, `Ctrl+End` | Go to the first or the last color     |
| Palette     | `Enter` or `Space`      | Choose the color                      |
| Dialogs     | `Esc`                   | Cancel and close                      |

The list shown by the dialog is defined in
[`SHORTCUT_GROUPS`](/en/reference/api/features/shell/variables/shortcut_groups/).
