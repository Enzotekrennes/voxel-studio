---
title: From the editor to Blender
description: Export a scene with its build steps and let the import script for Blender 5.1 create the construction animation and the VS_Target empty.
---

The script `blender/voxel_studio_import.py` imports a `.glb` exported by Voxel Studio and
turns its build order into an animation:

- each build step pops into view, growing from scale 0 to 1, when its turn comes;
- an empty named `VS_Target` moves to the center of each step when the step starts.
  Attach your own hand model to it, by parenting or with a constraint. The script
  provides and animates no hand model.

The script is tested with **Blender 5.1** (5.1.1). Earlier versions are not verified: the
animation interface it uses changed between Blender 4 and 5.

## The whole path

1. In the editor, choose "Exporter > .glb avec étapes". [Files](/en/guides/files/#export-for-blender-glb)
   describes what the file contains.
2. In Blender, run the script on that file, as an add-on or from the command line.
3. Play the animation, then attach your hand model to `VS_Target`.

## Install as an add-on

1. In Blender, open `Edit > Preferences > Add-ons`.
2. Open the menu at the top right of the panel (down arrow) and choose
   `Install from Disk...`.
3. Pick `voxel_studio_import.py` and enable "Voxel Studio Import" if it is not already.

Then use `File > Import > Voxel Studio (.glb)`, pick the file, and set the options in the
side panel of the file browser.

## Run without installing

From the **Scripting** tab: open `voxel_studio_import.py` in the text editor and press
`Run Script`. The file browser of the importer opens.

From the **command line**, Blender opens with the animated scene:

```bash
blender --python blender/voxel_studio_import.py -- --input scene.glb --frames-per-step 12
```

With `--background`, the exit code is 0 on success, 1 if the file is rejected and 2 if
the arguments are invalid. The script does not save the `.blend` file.

On Windows, if `blender` is not on the `PATH`, use the full path of `blender.exe`.

## Options

| Add-on option       | Command line            | Default  | Meaning                                                       |
| ------------------- | ----------------------- | -------- | ------------------------------------------------------------- |
| Frames per Step     | `--frames-per-step`     | 12       | Frames each step takes to appear; 1 or more                   |
| One Object per Step | `--one-object-per-step` | off      | Keep each step whole: see [Separate pieces](#separate-pieces) |
| (chosen file)       | `--input`               | required | Path of the `.glb` exported by Voxel Studio                   |

## What the import creates

| In the Blender file                       | Description                                                                                     |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Collection `Voxel Studio`                 | Holds the step objects and `VS_Target`                                                          |
| Objects `step_0001`, `step_0002`…         | One per step, named after its step number, with the custom property `step`                      |
| Objects `step_0006_001`, `step_0006_002`… | The pieces of a step made of several separate pieces                                            |
| Material `voxel_vertex_colors`            | One, shared by all steps: matte, non-metallic, its base color read from the vertex colors       |
| Empty `VS_Target`                         | One location keyframe per step, on the center of the whole step, at the start frame of the step |
| Frame range of the scene                  | Frame 1 to the end of the last step; the current frame is set to 1                              |

The materials and images described by the file are not kept: only its geometry, vertex
colors and step numbers are.

### Timing

The animation starts at frame 1. The step of rank `n` starts at frame
`1 + frames_per_step × (n − 1)`:

| Frames per step | Step 1 | Step 2 | Step 3 | Last frame for 3 steps |
| --------------- | ------ | ------ | ------ | ---------------------- |
| 12              | 1      | 13     | 25     | 37                     |
| 24              | 1      | 25     | 49     | 73                     |

- Before its start, a step is at scale 0 and hidden in the viewport and in renders. The
  very first frame of the animation therefore shows nothing.
- It then grows from scale 0 to 1 over `frames_per_step` frames, fast then settling,
  without overshoot.
- It stays visible afterwards.
- Between two keyframes, `VS_Target` travels smoothly to the next step.

Steps are scheduled by rank, not by number. A file with steps 1, 4 and 9 plays them back
to back at frames 1, 13 and 25 with 12 frames per step: there is no pause for the missing
steps. Object names keep the real step number (`step_0009`).

### Separate pieces

A step often holds parts that do not touch: the two curbs of a road, a row of posts, the
windows of a wall. Grown as one object, these parts would fly in from the center of the
step and cross the model. The import therefore makes one object per piece, and each piece
grows from its own center.

- Parts joined by a face, along an edge or at a single corner are one piece. Two parts
  are separate pieces only when there is a gap between them.
- Only the faces that the file holds count. The editor does not write the faces hidden by
  an earlier step, so a column that goes through an earlier floor is two pieces, one
  above and one below; so are the outside and the inside of a closed hollow shape.
- All the pieces of a step start and end on the same frames. The number and the order of
  the steps, the length of the animation and `VS_Target` do not depend on the pieces.
- A step of a single piece keeps the plain name `step_0006`.

A step with more than **256 pieces** is kept as one object that grows from the center of
the step, and a warning names the step. This is the case of scattered voxels, for example
an imported `.vox` model, which arrives entirely in step 1. To animate such pieces one by
one, spread them over several steps in the editor.

"One Object per Step" (`--one-object-per-step`) turns all this off: every step is one
object that grows from the center of the step.

### Importing again

One Blender scene holds one Voxel Studio model. Importing again replaces the previous
import instead of duplicating it:

- the step objects are deleted and replaced by the new ones;
- `VS_Target` is kept and only its animation is rebuilt, so what you attached to it stays
  attached;
- the material `voxel_vertex_colors` is kept, with any setting you changed;
- other objects you put in the collection are left alone.

Changes made by hand to the step objects themselves (extra keyframes, modifiers) are
lost.

## Rejected files

The file is checked before the scene is changed. If it is rejected, an error explains why
and the Blender file is left as it was, a previous import included. A file is rejected
when:

- it does not exist or is not a readable glTF file;
- no object has a `step` property: it was not exported by Voxel Studio;
- a `step` is not a positive integer, or two objects carry the same step;
- the number of frames per step is below 1;
- the animation would end after frame 1,048,574, the last frame of a Blender scene. The
  error gives the highest number of frames per step that fits the file.

Objects of the file without a `step` property are not imported.

## Reference

The functions of the script are described in the
[reference of `voxel_studio_import`](/en/reference/blender/voxel-studio-import/).
`blender/README.md` in the repository holds the same instructions next to the script.
