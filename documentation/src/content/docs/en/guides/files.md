---
title: Files
description: The .voxstudio project file, the import and export of MagicaVoxel .vox files, and what the .glb export contains.
---

Voxel Studio reads and writes three kinds of files. Only the project file keeps
everything.

| File         | Button                             | Keeps the colors | Keeps the build steps | Used for                    |
| ------------ | ---------------------------------- | ---------------- | --------------------- | --------------------------- |
| `.voxstudio` | "Ouvrir", "Enregistrer"            | Yes              | Yes                   | Working files of the editor |
| `.vox`       | "Importer .vox", "Exporter > .vox" | Yes              | No                    | Exchange with MagicaVoxel   |
| `.glb`       | "Exporter > .glb avec étapes"      | Yes              | Yes                   | Animation in Blender        |

Files are named after the scene: a scene called "Coupe de route" is saved as
`Coupe de route.voxstudio`. Characters that a file system refuses are replaced by `-`.

Every file you open is checked entirely before the current scene is touched. A refused
file shows a message that says why, and the scene you were editing stays as it was. When
the current scene has changes that are not saved in a project file, the browser asks for
a confirmation before a file replaces it.

## Project file (`.voxstudio`)

"Enregistrer" (`Ctrl+S`) downloads the scene as a `.voxstudio` file. "Ouvrir" (`Ctrl+O`)
opens one. The scene comes back identical: voxels, colors, build steps and name.

Next to the scene name, the top bar tells whether the scene has changes since the last
save in a file: "Enregistré" or "Modifications non enregistrées". This status is about
the project file. The scene is also saved in the browser on its own: see
[Saving, offline use and privacy](/en/guides/saving-and-offline/).

### Format

A project file is a JSON document.

| Field         | Content                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| `version`     | Format version, `1`. A file with another version is refused                               |
| `name`        | Name of the scene; optional                                                               |
| `size`        | `x`, `y`, `z`: size of the grid in voxels, 1 to 256 per axis                              |
| `palette`     | The 255 colors as 1020 numbers from 0 to 255: red, green, blue, alpha of color 1, then 2… |
| `currentStep` | Step given to new voxels, 1 to `stepCount`                                                |
| `stepCount`   | Number of build steps, 1 to 65535                                                         |
| `voxels`      | The voxels, as one base64 string                                                          |

Once decoded, `voxels` is a list of 6-byte records, in no particular order:

| Bytes | Content                            |
| ----- | ---------------------------------- |
| 0     | `x`                                |
| 1     | `y` (height)                       |
| 2     | `z`                                |
| 3     | Color index, 1 to 255              |
| 4–5   | Build step, 16 bits, little endian |

`currentStep` is checked but not kept when a file is read: the editor only edits the last
step, so an opened scene always starts with its current step on the last one.

A file is refused when it is not JSON, lacks a field, has another version, declares a
size outside 1 to 256, or holds a voxel outside the grid, with color 0, with a step
outside the step count, or twice at the same position. Files above 128 MiB are refused
without being read. The exact rules are those of
[`parseProject`](/en/reference/api/features/storage/functions/parseproject/).

## MagicaVoxel file (`.vox`)

### Import

"Importer .vox" opens a `.vox` file as a new scene named after the file.

- Only the first model of the file is read. When the file holds several, a message says
  how many and that only the first was imported.
- Only the size, the voxels and the palette are read (`SIZE`, `XYZI` and `RGBA` chunks).
  The scene graph, layers and materials are skipped. A file without a palette gets the
  default palette of the format.
- Every voxel arrives in step 1: the format has no build steps.
- A `.vox` model has its Z axis up; the editor has its Y axis up. The model is turned,
  not mirrored.
- Files above 128 MiB are refused, as are models larger than 256 voxels on an axis.

The imported scene is marked as not saved: save it as a `.voxstudio` file to keep the
steps you add to it.

### Export

"Exporter > .vox" downloads the scene as a `.vox` file (format version 150) made of one
model with its palette. The build steps are not written; when the scene has more than one
step, the message says so. Exporting does not mark the scene as saved.

An empty scene exports nothing: a message says "La scène est vide : rien à exporter."

## Export for Blender (`.glb`)

"Exporter > .glb avec étapes" downloads a binary glTF file made for the
[Blender import script](/en/guides/blender/). The message gives the number of steps
written.

### What the file contains

| Element        | Content                                                                                                                           |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Nodes          | One mesh per build step that has voxels, named `step_0001`, `step_0002`… after the real step number                               |
| `extras.step`  | On each node: the step number. Blender imports it as the custom property `step`                                                   |
| Unit           | 1 voxel = 0.01 m: a 64-voxel model is a 64 cm tabletop model                                                                      |
| Axes           | Those of glTF, y up. Blender converts at import: glTF `(x, y, z)` becomes Blender `(x, -z, y)`                                    |
| Origin         | Center of the footprint of the grid, on its floor. It depends on the size of the grid, not on where the voxels are                |
| Node position  | The center of the bounding box of the step; the vertices are relative to it, so scaling a node grows the step from its own center |
| Colors         | Vertex attribute `COLOR_0`, linear RGB. One shared material, `voxel_vertex_colors`, matte and non-metallic                        |
| Scene `extras` | `voxelSize` (meters), `stepCount` (empty steps included), `formatVersion` (`1`), `generator`                                      |

Steps without voxels are not written, so step numbers can have gaps (`step_0001`,
`step_0004`).

### Merged faces

Each step is meshed on its own. Coplanar faces of the same color are merged into the
largest possible rectangles: a solid wall of 10 × 10 × 1 voxels of one color and one step
is 12 triangles. A face hidden by a voxel of the same step or of an earlier step is not
written.

### Large scenes

Meshing runs in one go and blocks the page while it lasts. A scene made of hundreds of
thousands of isolated voxels gives a very large file: see
[Known limits](/en/known-limits/#large-scenes).

An empty scene exports nothing: a message says "La scène est vide : rien à exporter."
