# Voxel Studio

**English** · [Français](README.fr.md)

[![CI](https://github.com/Enzotekrennes/voxel-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/Enzotekrennes/voxel-studio/actions/workflows/ci.yml)

A voxel editor that runs in the browser and remembers the order you built things in.
Every voxel carries the number of the build step it was placed in. The `.glb` export keeps
those steps, and a Blender script turns them into a construction animation.

<p align="center">
  <img src=".github/assets/editor.gif" width="960" alt="Voxel Studio showing a finished road cross-section: the camera orbits the model, the maquette preview adds soft shadows and bevels, then the timeline replays the twelve build steps one by one">
</p>

**[Try the editor](https://enzotekrennes.github.io/voxel-studio/)** ·
**[Documentation](https://enzotekrennes.github.io/voxel-studio/docs/)** (English and French)

## Features

- **Build**: a scene up to 256 voxels per axis, with the Add, Remove, Paint, Box and Fill
  tools, a color picker, mirror symmetry and a 255-color palette. Every action can be
  undone.
- **Build steps**: press `N` to start the next step. The timeline replays the
  construction step by step.
- **Files**: save and open project files (`.voxstudio`), import and export MagicaVoxel
  files (`.vox`), export `.glb` with one mesh per build step.
- **Maquette preview**: table, soft shadows, ambient occlusion and bevels, captured as a
  PNG at single or double size.
- **Offline**: once loaded, the editor reloads without a network.

The interface is in French. It needs a screen at least 1024 px wide, a mouse and a
keyboard, and a browser with WebGL 2 and hardware acceleration. It is tested in Chromium.

## From the editor to Blender

<p align="center">
  <img src=".github/assets/blender-render.png" width="640" alt="The road cross-section rendered in Blender after the import script ran">
</p>

1. In the editor, choose `Exporter > .glb avec étapes`.
2. In Blender 5.1, install `blender/voxel_studio_import.py` as an add-on, or run it from
   the command line:

   ```sh
   blender --python blender/voxel_studio_import.py -- --input scene.glb --frames-per-step 12
   ```

3. The script creates the step objects, their appearance animation and an empty named
   `VS_Target` that moves from step to step. Attach your own hand model to it.

[blender/README.md](blender/README.md) describes the options, what the import creates and
the files it rejects.

## Privacy

Nothing you build leaves your machine. There is no account, no server, no analytics and no
call to a third-party service. Scenes are saved in the storage of your browser (IndexedDB
and localStorage) and stay there until you clear the data of the site. The host that
serves the files (GitHub Pages for the public demo) sees the usual request logs, IP
address included, like any web host.

## Requirements

- [Node.js](https://nodejs.org/) 24
- [pnpm](https://pnpm.io/) 12
- Blender 5.1, only for the import script and its tests

## Run

```sh
pnpm install
pnpm dev       # development server, http://localhost:5173
pnpm build     # static site in dist/
pnpm preview   # serves that build locally
```

`npm run dev` works too once the dependencies are installed.

If the editor ever fails to start on a scene saved in the browser, open it with `?reset`
at the end of the address: it starts on an empty scene without reading the saved one.

## Test

```sh
pnpm lint        # ESLint and Prettier
pnpm typecheck   # TypeScript, strict mode
pnpm test        # unit tests (Vitest + Testing Library)
pnpm exec playwright install chromium   # once, before the first browser run
pnpm e2e         # browser tests (Playwright) against the production build
pnpm perf        # performance measurements on a 200,000-voxel scene, in perf-results/
```

The Blender script has its own tests, run by Blender 5.1 itself:

```sh
blender --background --python blender/tests/run_tests.py
blender --background --python blender/tests/acceptance_f6.py
```

Every push runs the lint, the type check, the unit tests and both builds
(`.github/workflows/ci.yml`). The browser and Blender tests run locally.

## Environment variables

None is required. `.env.example` documents the one read by the build.

| Variable     | Read by                        | Default  | Meaning                                                                                                    |
| ------------ | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `BASE_PATH`  | `pnpm dev`, `build`, `preview` | `/`      | Path the site is served under. Starts and ends with `/`. `/voxel-studio/` for a GitHub Pages project site. |
| `E2E_PORT`   | `pnpm e2e`                     | `4173`   | Port of the preview server of the browser tests. The next port is used too.                                |
| `PERF_PORT`  | `pnpm perf`                    | `4174`   | Port of the preview server of the performance run.                                                         |
| `PERF_LABEL` | `pnpm perf`                    | `latest` | Name of the folder of `perf-results/` the results are written to.                                          |

## Documentation

The documentation is published at <https://enzotekrennes.github.io/voxel-studio/docs/>.
Its source, in English and in French, lives in `documentation/`: guides for the editor,
the file formats and the Blender script, plus the API reference generated from the code.
It has its own dependencies.

```sh
cd documentation
pnpm install
pnpm dev     # development server
pnpm build   # checks every internal link, writes the site to documentation/dist/
```

Set `DOCS_BASE_PATH` when it is not served from the root of its domain; see
[documentation/README.md](documentation/README.md).

## Deploy

The site is static: any host that serves the content of `dist/` works. Set `BASE_PATH` at
build time when the site is not served from the root of its domain.

The repository carries a GitHub Pages workflow, `.github/workflows/deploy-pages.yml`. It
never runs on its own.

1. In the repository on GitHub, set `Settings > Pages > Source` to "GitHub Actions".
2. In `Settings > Environments > github-pages`, restrict deployments to the `main` branch.
3. In the `Actions` tab, pick "Deploy to GitHub Pages" and choose "Run workflow".

The workflow lints, type-checks, runs the unit tests, builds the editor for
`/<repository>/` and the documentation site for `/<repository>/docs/`, then publishes
both. The documentation is not cached for offline use.

Every site of one GitHub account shares the same origin (`<account>.github.io`), so they
share browser storage and the offline cache: keep the other sites of the account free of
third-party scripts, or serve the editor from its own domain.

## Maintenance scripts

```sh
node scripts/generate-app-icons.mjs   # after changing public/icons/app-icon.svg
pnpm vitest run --config scripts/glb-fixture.vitest.config.mjs   # after a deliberate change of the .glb export
```

Lint and format the Python code with [Ruff](https://docs.astral.sh/ruff/), from the
`blender/` folder:

```sh
uvx ruff check .
uvx ruff format --check .
```

## License

[MIT](LICENSE)
