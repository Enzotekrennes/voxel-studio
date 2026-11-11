# Voxel Studio import script for Blender

`voxel_studio_import.py` imports a `.glb` exported by the Voxel Studio editor and turns its
build order into an animation:

- each build step is one object that pops into view (scale 0 to 1) when its turn comes;
- an empty named `VS_Target` moves to the center of each step when the step starts. Attach
  your hand model to it (parenting or a constraint). The script provides and animates no
  hand model.

Tested with **Blender 5.1** (5.1.1). Earlier versions are not verified: the animation API
used here (layered actions, slots) changed between Blender 4 and 5.

## Install as an add-on

1. In Blender, open `Edit > Preferences > Add-ons`.
2. Open the menu at the top right of the panel (down arrow) and choose `Install from Disk...`.
3. Pick `voxel_studio_import.py` and enable "Voxel Studio Import" if it is not already.

The single file is installed as a legacy add-on; no extension manifest is needed.

Then use `File > Import > Voxel Studio (.glb)`, pick the file, and set the options in the
side panel of the file browser.

## Run without installing

From the **Scripting** tab: open `voxel_studio_import.py` in the text editor and press
`Run Script`. The file browser of the importer opens.

From the **command line**, Blender opens with the animated scene:

```
blender --python voxel_studio_import.py -- --input scene.glb --frames-per-step 12
```

With `--background`, the exit code is 0 on success, 1 if the file is rejected and 2 if the
arguments are invalid. The script does not save the `.blend` file.

## Options

| Add-on option   | Command line        | Default  | Meaning                                     |
| --------------- | ------------------- | -------- | ------------------------------------------- |
| Frames per Step | `--frames-per-step` | 12       | Frames each step takes to appear; 1 or more |
| (chosen file)   | `--input`           | required | Path of the `.glb` exported by Voxel Studio |

The add-on option cannot go below 1. The animation must also end at frame 1 048 574 or
before, the last frame of a Blender scene: see [Rejected files](#rejected-files).

## What the import creates

- A collection named `Voxel Studio`, holding the step objects and `VS_Target`.
- One object per step, named `step_0001`, `step_0002`... after its step number, with the
  custom property `step`.
- One material, `voxel_vertex_colors`, shared by all steps. The script creates it: matte,
  non-metallic, back faces hidden, as in the editor. Its base color comes from a Color
  Attribute node, so the vertex colors show in the viewport (Material Preview and
  Rendered modes) and in renders. The materials and images described by the file are not
  kept: only its geometry, vertex colors and step numbers are.
- The animation, starting at frame 1. The step of rank `n` starts at
  `1 + frames_per_step x (n - 1)`:
  - before its start, the step is at scale 0 and hidden in the viewport and in renders;
  - it then grows from scale 0 to 1 over `frames_per_step` frames (cubic ease-out: fast,
    then settling, without overshoot), from its own center;
  - it stays visible afterwards.
- `VS_Target`: one location keyframe per step, on the center of the step, at the start
  frame of the step. Between two keyframes it travels smoothly to the next step.
- The frame range of the scene: frame 1 to the end of the last step
  (`1 + frames_per_step x number of steps`); the current frame is set to 1.

### Gaps in step numbers

Steps are scheduled by **rank**, not by number. A file with steps 1, 4 and 9 (the steps in
between have no voxel) plays them back to back at frames 1, 13 and 25 with 12 frames per
step: there is no pause for the missing steps. Object names keep the real step number
(`step_0009`).

### Importing again

One Blender scene holds one Voxel Studio model. Importing again **replaces** the previous
import instead of duplicating it:

- the step objects of the `Voxel Studio` collection (those with a `step` property) are
  deleted with their meshes and animation, then replaced by the new ones. This includes
  the steps you moved to a collection nested in `Voxel Studio`; the nested collections
  themselves are kept, and the new steps go back to `Voxel Studio`;
- `VS_Target` is kept and only its animation is rebuilt, so what you attached to it stays
  attached;
- the material `voxel_vertex_colors` is kept, with any setting you changed;
- other objects you put in the collection are left alone.

This holds whichever collection is active in the Outliner, the `Voxel Studio` collection
and those nested in it included, and when that collection is hidden or excluded from the
view layer.

Changes made by hand to the step objects themselves (extra keyframes, modifiers) are lost.

### Rejected files

The file is checked before the scene is changed. If it is rejected, an error explains why
and the Blender file is left as it was, a previous import included. A file is rejected when:

- it does not exist or is not a readable glTF file;
- no object has a `step` property (it was not exported by Voxel Studio);
- a `step` is not a positive integer, or two objects carry the same step;
- the number of frames per step is below 1;
- the animation would end after frame 1 048 574, the last frame of a Blender scene
  (`1 + frames_per_step x number of steps` is too high). The error gives the highest
  number of frames per step that fits the file.

Objects of the file without a `step` property are not imported. Neither are its materials
and images: a texture that points to an image file outside the `.glb` is not loaded into
the Blender file.

## Conventions of the `.glb` file

Written by the editor (`src/features/formats/glb/glb-builder.ts`):

- Unit: 1 voxel = 0.01 m.
- Axes: glTF, y up. Blender converts at import: glTF `(x, y, z)` becomes Blender
  `(x, -z, y)`.
- Origin: center of the footprint of the grid, on its floor.
- One root node per step that has voxels, named `step_0001`... after the real step number
  (gaps are possible), with `extras.step`. Blender imports it as the custom property `step`.
- The translation of a node is the center of the bounding box of its step; vertices are
  relative to that center.
- Colors: vertex attribute `COLOR_0`, linear RGB; one shared material,
  `voxel_vertex_colors`, matte and non-metallic. The script reads the vertex colors and
  builds its own material of the same name.
- Scene `extras`: `voxelSize`, `stepCount`, `formatVersion` (1), `generator`. The script
  does not read them.

## Development

The tests run inside Blender, on `tests/fixtures/three-steps.glb` (written by the editor,
see `scripts/generate-glb-fixture.test.mjs`; do not edit it by hand). From the root of the
repository:

```
blender --background --python blender/tests/run_tests.py
```

The exit code is non-zero if a test fails. On Windows, if `blender` is not on the `PATH`,
use the full path, for example
`"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"`.

Lint and format with [uv](https://docs.astral.sh/uv/) and Ruff, from the `blender/` folder:

```
uv run ruff check .
uv run ruff format --check .
```

`uvx ruff check .` and `uvx ruff format --check .` work too, without creating the project
environment. Blender ships no type stubs for `bpy`, so there is no type checker: Ruff
enforces type annotations on every signature (rule set `ANN`).
