---
title: Tour of the editor
description: The screen of Voxel Studio, its tools, the palette, mirror symmetry, undo and redo, and the camera with the mouse and the keyboard.
---

This page goes around the editor: where things are, what each tool does and how to move
the camera. Labels are quoted in French, as the interface shows them.

## The screen

| Area          | Where  | What it holds                                                                                                                                              |
| ------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar       | Top    | Scene name and save status, "Nouveau", "Ouvrir", "Enregistrer", "Importer .vox", "Exporter", undo and redo, "Aperçu maquette", "Capture PNG", "Raccourcis" |
| Tool column   | Left   | Ajouter, Supprimer, Peindre, Boîte, Remplissage, then the symmetry control                                                                                 |
| 3D view       | Center | The scene on its table, the hover cursor, and a hint that says what a click does with the active tool                                                      |
| Palette panel | Right  | The colors of the scene and the editor of the active color                                                                                                 |
| Timeline      | Bottom | The build steps and their replay: see [Build steps and replay](/en/guides/build-steps/)                                                                    |

Below 1280 px of window width, the buttons of the top bar show their icon only; their
name is in the tooltip. Below 1024 px, a message replaces the editor: it needs a wide
screen, a mouse and a keyboard. Without WebGL 2, a message replaces the editor too.

## Create a scene

"Nouveau" (`Ctrl+Alt+N`) opens the "Nouvelle scène" dialog:

- "Nom": the name of the scene, also used to name the files you save and export.
- "Largeur (X)", "Hauteur (Y)" and "Profondeur (Z)": the size of the grid, from 1 to 256
  voxels per axis, 32 by default. Three buttons fill in 32³, 64³ and 128³.
- "Créer la scène" creates an empty scene with the default palette. It is disabled while
  a size is invalid.

When the current scene has changes that are not saved in a file, the dialog says so and
offers "Enregistrer d'abord".

The size of a scene cannot be changed afterwards, and neither can its name.

## Tools

One tool is active at a time. Select it in the tool column or with its key.

| Tool        | Key | What a left click does                                                                           |
| ----------- | --- | ------------------------------------------------------------------------------------------------ |
| Ajouter     | `A` | Adds a voxel of the active color against the face you point at, or on the ground of the grid     |
| Supprimer   | `E` | Removes the voxel you point at                                                                   |
| Peindre     | `P` | Gives the voxel you point at the active color; the voxel keeps its build step                    |
| Boîte       | `B` | Drag between two corners to create a solid block of the active color                             |
| Remplissage | `R` | Repaints the voxel you point at and every voxel of the same color connected to it through a face |

- **Dragging** with Ajouter, Supprimer or Peindre chains the edits. One drag is one
  action: it is undone in one go.
- **Hover cursor**: before you click, a translucent voxel shows which cell the tool will
  act on. With Supprimer, the voxel about to be removed is outlined in the delete color.
- **Boîte**: nothing is written before you release the button. Each corner is the cell
  Ajouter would fill under the pointer: dragging over the ground gives a slab one voxel
  high, and releasing against existing voxels raises the far corner. The hint at the
  bottom of the view shows the dimensions of the box. `Esc` cancels the box being
  dragged. A box that sticks out of the grid keeps only the part inside it. A box of more
  than 262,144 cells (64³), mirror images included, creates nothing, and a message says
  so.
- **Remplissage** changes colors only: the voxels keep their build step.
- **Color picker**: `Alt` + left click takes the color of the voxel you point at as the
  active color, whatever the active tool.

New voxels always get the current build step. Tools are disabled while the timeline
replays the construction or shows an earlier step: see
[Build steps and replay](/en/guides/build-steps/#editing-is-locked-during-the-replay).

## Palette

A scene has 255 colors, shown in a grid of 16 columns in the order of their index (the
order of the `.vox` format).

- Click a color to make it the active color. From the keyboard, the grid is a single tab
  stop: the arrow keys move in it, `Enter` or `Space` chooses.
- Under the grid, the active color shows its number and its hex code. "Modifier" opens the
  color picker of the browser; "Code hexadécimal" takes a code such as `#8F6A4B`.
- Editing a color changes every voxel that uses it: voxels store the index of their
  color, not the color itself.

## Symmetry

The last button of the tool column opens the menu of the three mirror axes: "Axe X ·
gauche ↔ droite", "Axe Y · haut ↔ bas" and "Axe Z · avant ↔ arrière". Each axis is turned
on or off on its own, and several can be on together. `S` toggles the X axis.

- The mirror plane of an axis stands at the center of the grid. While an axis is on, a
  translucent sheet shows where it is.
- Ajouter, Supprimer, Peindre and Boîte act on the pointed cell and on its mirror images.
  The mirrored voxels belong to the same action: one undo removes them together.
- Remplissage is never mirrored: repaint a symmetric model with one click on each side.

## Undo and redo

| Action   | Keys                       |
| -------- | -------------------------- |
| Annuler  | `Ctrl+Z`                   |
| Rétablir | `Ctrl+Y` or `Ctrl+Shift+Z` |

On macOS, Command replaces Ctrl. The history keeps the last 100 actions, within two
million changed voxels in total; beyond that, the oldest actions are forgotten.

Undo is about voxels only. Creating a build step is not an action of the history: undoing
removes the voxels of a step, never the step itself.

## Camera

The camera turns around the scene and never goes below the table.

| Move                  | Mouse                                              | Keyboard, when the 3D view has the focus |
| --------------------- | -------------------------------------------------- | ---------------------------------------- |
| Turn around the scene | Right button drag                                  | Arrow keys                               |
| Slide the view        | Middle button drag, or `Shift` + right button drag | `Shift` + arrow keys                     |
| Zoom                  | Wheel                                              | `+` and `−`                              |

One press of an arrow key turns the camera by 15 degrees. Laying voxels needs the mouse:
there is no keyboard equivalent for pointing at a cell.

## Messages

Messages appear at the bottom right of the 3D view. A confirmation disappears by itself;
an error stays until you close it and tells what to do next.

[Keyboard shortcuts](/en/guides/keyboard-shortcuts/) lists every key on one page.
