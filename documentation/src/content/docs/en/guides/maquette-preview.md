---
title: Maquette preview and PNG capture
description: Show the scene as a model on a table, with soft shadows, ambient occlusion and bevels, and capture it as a PNG image.
---

The 3D view has two render modes. The editing view, the default, is tuned for speed. The
maquette preview shows the scene as a small model standing on a wooden table, to judge it
before going to Blender and to capture an image of it.

## Switch to the preview

Turn on "Aperçu maquette" in the top bar. Turn it off to come back to the editing view.
Editing works in both modes, and the mode is kept when you open another scene.

|                   | Editing view                                | Maquette preview                               |
| ----------------- | ------------------------------------------- | ---------------------------------------------- |
| Table             | Grid and footprint of the scene visible     | Plain table, no grid                           |
| Shadows           | None                                        | Soft shadows cast by the main light            |
| Ambient occlusion | Light, at the corners of neighboring voxels | The same, plus occlusion computed on the image |
| Voxel edges       | Sharp                                       | Beveled: light catches the edges               |

The bevel is a lighting effect: the shape of the voxels and the outline of the model do
not change. Both modes use the AgX tone mapping, so that colors are close to the final
render.

## When the preview is unavailable

The preview needs a rendering capability that some graphics cards or browsers lack, and
it may also fail to start. The switch then goes back to off and is disabled; its tooltip
gives the reason, and a message says it once:

| Reason shown after "Indisponible :"                                              | Meaning                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------ |
| "cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision" | A required rendering capability is missing |
| "l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur"        | The preview failed when it started         |
| "l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur"     | The preview failed while it was running    |

The editing view keeps working in every case.

## Capture a PNG

"Capture PNG" downloads an image of the 3D view, named after the scene.

- The image is always rendered as the maquette preview, even when the editing view is on
  screen; the screen does not change.
- It shows the scene from the current camera, at the step the timeline shows, without the
  grid, the hover cursor, the mirror planes or the interface.
- The arrow next to the button, "Taille de la capture", offers two sizes:

| Menu item               | Size of the image                             |
| ----------------------- | --------------------------------------------- |
| "×1 · taille de la vue" | The pixels of the 3D view. Same as the button |
| "×2 · double taille"    | Twice as many pixels on each side             |

An image above 16 megapixels (4096 × 4096), or larger than the graphics card can draw, is
scaled down; its proportions are kept. The message gives the final size, for example
"« Coupe de route.png » capturé · 2496 × 1512 px".

When the preview is unavailable, the capture is made with the rendering of the editing
view, on a plain table, and the message says so.

To capture one moment of the construction, show its step in the timeline first: see
[Build steps and replay](/en/guides/build-steps/#the-timeline).
