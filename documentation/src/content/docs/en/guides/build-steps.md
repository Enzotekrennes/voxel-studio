---
title: Build steps and replay
description: How voxels get their build step, how to start the next step, and how the timeline replays the construction.
---

A build step is one beat of the construction: the foundation, then the walls, then the
roof. Voxel Studio stores the step of every voxel, replays the steps in the editor and
writes them to the `.glb` export, where Blender turns each step into one moment of the
animation.

## How a voxel gets its step

- A new scene starts on step 1. Every voxel you add gets the **current step**.
- Peindre and Remplissage change the color of a voxel and keep its step.
- Supprimer removes the voxel, with its step.

## Start the next step

Press `N`, or click "Étape suivante" at the right of the timeline. A new step is created
after the last one and becomes the current step: the voxels placed from then on carry it.

A new step is refused, with a message, when:

- the current step holds no voxel yet. An empty step would be a dead beat in the
  animation, and pressing `N` twice by accident would shift every later step;
- the timeline replays the construction or shows an earlier step;
- the scene already has 65,535 steps, the most a voxel can store.

Creating a step is not part of the undo history. If you undo or remove every voxel of a
step, the step stays, empty; the `.glb` export skips empty steps.

:::note
In this version, a scene is only edited on its last step. You cannot go back to add
voxels to an earlier step.
:::

## The timeline

The timeline is the band at the bottom of the editor.

| Part               | What it shows                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Transport, left    | "Aller au début", "Reculer d'une étape", "Lire" or "Pause", "Avancer d'une étape", "Aller à la fin", "Vitesse de lecture" |
| Step strip, middle | One block per step, with its number and a gauge of its voxels                                                             |
| Status line        | The step shown, the number of steps and the voxels shown, for example "Étape 2 / 7 · 34 voxels"                           |
| "Étape suivante"   | Creates the next step (`N`)                                                                                               |

In the strip:

- the current step, where new voxels go, is marked "En cours";
- a marker above a block is the playhead: the 3D view shows the scene up to that step,
  and the later blocks are dimmed;
- an empty step has a dashed border.

Click a block to show the scene as it was at the end of that step.

## Replay the construction

"Lire" plays the steps one after the other up to the last one. It starts from the step
shown, or from step 1 when the last step is shown. A scene with a single step has nothing
to play.

At speed 1×, each step stays on screen for half a second. That is the pace of the Blender
animation with its default setting, 12 frames per step at 24 frames per second, so the
replay previews the final timing. "Vitesse de lecture" offers half and double speed.

When the timeline has the keyboard focus:

| Keys          | Action                          |
| ------------- | ------------------------------- |
| `Space`       | Play or pause the replay        |
| `←` `→`       | Show the previous or next step  |
| `Home`, `End` | Show the first or the last step |

The replay also works in the [maquette preview](/en/guides/maquette-preview/): a voxel
hidden by the replay casts no shadow.

## Editing is locked during the replay

While the replay is playing, or stopped on a step before the last one, the scene cannot be
edited: the tools, undo, redo and "Étape suivante" are disabled, and their tooltip says
why.

| Situation                | Message                                               | What to do                                                    |
| ------------------------ | ----------------------------------------------------- | ------------------------------------------------------------- |
| The replay is playing    | "Arrêtez la lecture pour modifier la scène."          | Click "Aller à la fin", or let the replay reach the last step |
| An earlier step is shown | "Revenez à la dernière étape pour modifier la scène." | Click "Aller à la fin"                                        |

## Where the steps go

| File         | Steps                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------- |
| `.voxstudio` | Kept: every voxel is saved with its step                                                    |
| `.glb`       | Kept: one mesh per step that has voxels                                                     |
| `.vox`       | Lost: the format has no place for them. An imported `.vox` model arrives entirely in step 1 |

[Files](/en/guides/files/) describes each format;
[From the editor to Blender](/en/guides/blender/) shows what the steps become.
