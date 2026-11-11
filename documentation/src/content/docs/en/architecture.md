---
title: Architecture
description: How the editor is organized, how data flows from a click to a file, the data model, the file formats and the decisions behind them.
---

This page is for people who change the code. It explains how the editor is built, where
things live and why the main choices were made. Signatures are in the
[TypeScript reference](/en/reference/api/), generated from the comments of the code.

## Stack

| Part            | Choice                                                                  | Why                                                        |
| --------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| Application     | Vite, React 19, strict TypeScript                                       | A static single-page site, with no server                  |
| 3D view         | Three.js, driven imperatively                                           | Keeps 200,000 voxels fluid; React is limited to the panels |
| Interface state | Zustand stores                                                          | Shared by React components and by code outside React       |
| Styles          | CSS with custom properties (`src/styles/tokens.css`)                    | One source for every color, spacing and radius             |
| Data            | IndexedDB for the automatic save, `.voxstudio` files validated with Zod | Local, offline, no personal data                           |
| Offline         | `vite-plugin-pwa` (service worker)                                      | The editor reloads without a network                       |
| Blender         | One Python script for Blender 5.1, in `blender/`                        | Installed as an add-on or run from the command line        |
| Tooling         | pnpm, ESLint, Prettier, Vitest, Playwright; Ruff for the Python code    |                                                            |

There is no back end and no automation: everything happens in the browser.

## Repository layout

```text
src/
  features/
    scene/      grid in chunks, palette, commands, history (pure TypeScript)
    editing/    ray picking, tools, symmetry, editing store
    viewport/   Three.js engine, chunk meshing, camera, maquette preview
    steps/      current step, replay
    storage/    automatic save, project file
    formats/    .vox, greedy mesher, .glb
    offline/    base path, service worker registration
    shell/      top bar, tool column, palette panel, timeline, dialogs
  components/ui/  generic interface components
  lib/            content security policy, Zod configuration
  styles/         design tokens and base styles
blender/          voxel_studio_import.py, its tests and their reference file
e2e/              browser tests and performance run
scripts/          maintenance scripts
documentation/    this site
```

Each feature exposes its public interface in an `index.ts`; other features import from
there only. These index files are the modules of the
[TypeScript reference](/en/reference/api/).

## Data flows

| Flow         | Path                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Editing      | Mouse → ray through the grid → tool → command (difference of voxels) → grid, chunks flagged as modified → those chunks meshed again → frame |
| Steps        | `N` → current step incremented → voxels placed next carry it. Timeline → step threshold of the voxel material                               |
| Local save   | Command applied → delayed write to IndexedDB. Page hidden or left → synchronous copy to `localStorage`                                      |
| Project file | "Enregistrer" → JSON document downloaded. "Ouvrir" → validation → new scene                                                                 |
| `.vox`       | File → `SIZE`, `XYZI`, `RGBA` chunks → new scene with its palette. Scene → file                                                             |
| `.glb`       | Grid → greedy meshing per step → Three.js scene, one mesh per step → `GLTFExporter` → file                                                  |
| Blender      | `.glb` → glTF importer of Blender → custom property `step` → scale keyframes per object and location keyframes of `VS_Target`               |

The only inputs the application does not control are the files opened by the user
(`.voxstudio`, `.vox`) and the scene found in the browser storage. Each is validated
entirely (size, bounds, voxel count, weight) before the current scene is replaced.

## Data model

| Object  | Content                                                                            | Reference                                                                    |
| ------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Scene   | Name, voxel grid, palette, current step, number of steps                           | [`Scene`](/en/reference/api/features/scene/interfaces/scene/)                |
| Grid    | Size of 1 to 256 voxels per axis, stored in chunks of 32³ allocated on first write | [`VoxelGrid`](/en/reference/api/features/scene/classes/voxelgrid/)           |
| Voxel   | Color index on 1 byte (0 = empty) and build step on 2 bytes (1 to 65535)           | [`Voxel`](/en/reference/api/features/scene/interfaces/voxel/)                |
| Palette | 255 RGBA colors, addressed by the index 1 to 255                                   | [`Palette`](/en/reference/api/features/scene/classes/palette/)               |
| Command | The voxels one action changes, before and after; never a copy of the grid          | [`Command`](/en/reference/api/features/scene/interfaces/command/)            |
| History | Undo and redo stacks, bounded to 100 commands and 2 million changed voxels         | [`CommandHistory`](/en/reference/api/features/scene/classes/commandhistory/) |

## File formats

| Format       | Written by                                | Read by                          | Described in                                                   |
| ------------ | ----------------------------------------- | -------------------------------- | -------------------------------------------------------------- |
| `.voxstudio` | `src/features/storage/project-file.ts`    | The same file                    | [Project file](/en/guides/files/#project-file-voxstudio)       |
| `.vox`       | `src/features/formats/vox/vox-writer.ts`  | `vox-reader.ts`, same folder     | [MagicaVoxel file](/en/guides/files/#magicavoxel-file-vox)     |
| `.glb`       | `src/features/formats/glb/glb-builder.ts` | `blender/voxel_studio_import.py` | [Export for Blender](/en/guides/files/#export-for-blender-glb) |

The automatic save stores the text of a project file, so a restored scene goes through
the same validation as an opened file.

## Key decisions

| #   | Decision                                                                                                                                                          | Instead of                                                   | Reason                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| D1  | Three.js driven imperatively; React for the interface only                                                                                                        | react-three-fiber                                            | Chunk rendering and ray picking run outside the React cycle; less overhead at 200,000 voxels |
| D2  | Vite, static single-page application                                                                                                                              | Next.js                                                      | No server and no routing                                                                     |
| D3  | Grid cut into chunks of 32³; per voxel, a color index (1 byte) and a step (2 bytes)                                                                               | One dense array; a list of objects                           | Compact memory; only the modified chunk is meshed again                                      |
| D4  | Editing view: one mesh per chunk, hidden faces removed. Greedy meshing kept for the export                                                                        | One instanced mesh per voxel                                 | Fewer triangles and one draw call per chunk; meshing a chunk stays instantaneous             |
| D5  | Replay: a step attribute per vertex and a threshold in the shader                                                                                                 | Meshing again at each move of the timeline                   | The timeline is browsed without recomputing geometry                                         |
| D6  | `.glb`: one mesh per step (`step_0001`…), `extras.step` on each node, vertex colors, greedy meshing per step                                                      | A custom per-vertex attribute; a JSON file next to the model | One Blender object per step: the animation is a matter of animating objects; one file        |
| D7  | Ray picking by walking the grid cell by cell (DDA), on the data                                                                                                   | The Three.js raycaster on the geometry                       | A cost independent of the number of triangles; gives the voxel and the face directly         |
| D8  | Undo and redo by commands that store the difference of voxels                                                                                                     | A full copy of the grid                                      | Bounded memory on large scenes                                                               |
| D9  | `.vox`: grid limited to 256 per axis and 255 colors; the import reads the first model and puts everything in step 1; the export loses the steps                   | Handling the whole `.vox` scene graph                        | `.vox` is an exchange format with MagicaVoxel, not a working format                          |
| D10 | Blender script: each step appears by a scale animation; the pieces of a step grow each from its own center; the empty `VS_Target` sits on the center of each step | Animating a hand model                                       | The hand is attached to the target by the user                                               |
| D11 | Interface texts in French, code and comments in English                                                                                                           | A bilingual interface                                        | Translating the interface is out of scope                                                    |

## Things to know before changing the code

- **Steps and faces.** In the editing view and in the export, a face between two voxels is
  left out only when the neighbor belongs to the same step or to an earlier one. A step
  therefore stays a closed shape while the later steps are hidden.
- **Editing lock.** The editing store enforces a lock but does not decide when to set it:
  the steps feature does, during the replay. See
  [`EditLock`](/en/reference/api/features/editing/interfaces/editlock/).
- **File actions.** The shell knows no file format. Each feature plugs its action into
  the top bar through
  [`FileActions`](/en/reference/api/features/shell/type-aliases/fileactions/); `src/App.tsx`
  does the wiring.
- **Design tokens.** Colors, including those of the 3D scene, are read from
  `src/styles/tokens.css`. The numeric settings of the render are in
  `src/features/viewport/render-config.ts`, each with its justification.
- **Content Security Policy.** Production builds carry a policy in their entry page; the
  development server has none. Zod is configured not to compile schemas, which the policy
  would refuse.
- **Offline.** The service worker caches every file of the build and never takes over a
  running page on its own: see
  [`startOfflineSupport`](/en/reference/api/features/offline/functions/startofflinesupport/).

## Code documentation

Every file starts with a header that says what it is responsible for, and every function
has a TSDoc comment (ESLint enforces it). The reference of this site is generated from
those comments: to correct the reference, correct the comment. The Python script follows
the Google docstring style, checked by Ruff; its reference is
[`voxel_studio_import`](/en/reference/blender/voxel-studio-import/).
