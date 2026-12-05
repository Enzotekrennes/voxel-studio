---
title: Voxel Studio
description: A voxel editor that runs in the browser, remembers the order a model was built in and exports it to Blender as a construction animation.
---

Voxel Studio is a voxel editor that runs in the browser and remembers the order you built
things in. Every voxel carries the number of the **build step** it was placed in. The
`.glb` export keeps those steps, and a script for Blender 5.1 turns them into a
construction animation.

The editor is online: [Try the editor](https://enzotekrennes.github.io/voxel-studio/).

![Voxel Studio replaying a road cross-section on its timeline: the twelve build steps appear one by one, the camera orbits the finished model, then the maquette preview adds soft shadows and bevels](../../../../../.github/assets/editor.gif)

## What it does

- Build a scene of up to 256 voxels per axis with the Ajouter, Supprimer, Peindre, Boîte
  and Remplissage tools, a color picker, mirror symmetry and a palette of 255 colors.
  Every action can be undone.
- Press `N` to start the next build step. The timeline replays the construction step by
  step.
- Save and open project files (`.voxstudio`), import and export MagicaVoxel files
  (`.vox`), export `.glb` with one mesh per build step.
- Switch to the maquette preview (table, soft shadows, ambient occlusion, bevels) and
  capture it as a PNG.
- Keep working offline: once loaded, the editor reloads without a network.
- In Blender 5.1, the import script makes each step appear in order and animates an empty
  named `VS_Target` that moves from step to step.

![The same model rendered in Blender after the import script ran](../../../../../.github/assets/blender-render.png)

## Who it is for

- People who build voxel models and want their construction as an animation, without
  redoing the build order by hand in Blender.
- Anyone curious: the editor is a static site, with no account and no server. Nothing you
  build leaves your machine.

The interface of the editor is in French. This documentation quotes its labels as they
appear on screen ("Exporter", "Aperçu maquette", "Étape suivante").

## What you need

- A screen at least 1024 px wide, a mouse and a keyboard.
- A browser with WebGL 2 and hardware acceleration. The editor is tested in Chromium.
- Blender 5.1 for the animation; earlier versions are not verified.

## Where to go next

| You want to                                 | Read                                                            |
| ------------------------------------------- | --------------------------------------------------------------- |
| Use the editor without installing anything  | [Try the editor](https://enzotekrennes.github.io/voxel-studio/) |
| Run the editor on your machine              | [Getting started](/en/getting-started/)                         |
| Learn the tools, the palette and the camera | [Tour of the editor](/en/guides/editor/)                        |
| Understand build steps and the replay       | [Build steps and replay](/en/guides/build-steps/)               |
| Save, import and export                     | [Files](/en/guides/files/)                                      |
| Get the construction animation in Blender   | [From the editor to Blender](/en/guides/blender/)               |
| Publish the editor                          | [Deployment](/en/deployment/)                                   |
| Change the code                             | [Architecture](/en/architecture/) and [Tests](/en/testing/)     |
| Know what is not covered                    | [Known limits](/en/known-limits/)                               |
