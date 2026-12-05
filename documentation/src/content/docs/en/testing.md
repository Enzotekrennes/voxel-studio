---
title: Tests
description: The checks of the project and how to run them - lint, types, unit tests, browser tests, the performance run and the tests of the Blender script.
---

The project has four kinds of checks. The first three run in seconds and are the ones that
run on GitHub: the CI workflow runs them on every push to `main` and on every pull
request, and the deployment workflow runs them on the editor before it publishes. The
others only run on a development machine: see
[What is checked automatically](#what-is-checked-automatically).

| Check           | Command                                         | What it covers                                                    |
| --------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| Lint and format | `pnpm lint`                                     | ESLint (strict TypeScript rules, mandatory comments) and Prettier |
| Types           | `pnpm typecheck`                                | The TypeScript compiler, without output                           |
| Unit tests      | `pnpm test`                                     | Vitest, in a simulated browser: the rules of each feature         |
| Browser tests   | `pnpm e2e`                                      | Playwright and Chromium, on the production build                  |
| Performance run | `pnpm perf`                                     | Measurements on a scene of 200,000 voxels                         |
| Blender script  | `blender --background --python blender/tests/…` | The import script, run inside Blender 5.1                         |

## What is checked automatically

The repository carries two workflows, in `.github/workflows/`:

| Workflow                                           | Starts                                            | What it runs                                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`, named "CI"                               | On every push to `main` and on every pull request | `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` at the root, then `pnpm check:translations` and `pnpm build` in `documentation/` |
| `deploy-pages.yml`, named "Deploy to GitHub Pages" | By hand only                                      | The same commands, then the publication: see [Deployment](/en/deployment/#what-the-workflow-does)                                            |

The CI workflow publishes nothing, and its permissions are limited to reading the code.
Both workflows install the dependencies with `pnpm install --frozen-lockfile`, and a
failing step stops the run.

Neither workflow runs the browser tests, the performance run, the tests of the Blender
script or the Ruff checks of its Python code. The browser tests and the performance run
are sensitive to the load of the machine they run on, and the tests of the Blender script
need Blender: run them on a development machine before a publication.

## Lint, types and unit tests

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

Unit tests live next to the code they test, in `src/**/*.test.ts` and `*.test.tsx`. They
cover the rules of the editor: tools, symmetry, steps, file formats, automatic save, the
size of a capture.

The components a test rendered are unmounted after each test, before the `afterEach`
hooks written at the top level of the test file run: the globals, mocks and timers the
test replaced are still in place while the components unmount
(`sequence: { hooks: 'list' }` in `vite.config.ts`, explained at the top of
`vitest.setup.ts`). An `afterEach` written inside a `describe` still runs before the
unmount: restore there nothing a mounted component calls.

## Browser tests

The browser tests drive Chromium against the production build, so they exercise what is
actually published. Install the browser once:

```bash
pnpm exec playwright install chromium
```

Then run the tests:

```bash
pnpm e2e
```

- Two builds are served: one at the root of its server, and one built for the base path
  `/voxel-studio/`, as on GitHub Pages. Only the offline tests use the second one.
- Service workers are blocked, so that no test depends on a cache, except in the offline
  tests.
- The files `e2e/acceptance-f*.spec.ts` are the acceptance tests of the features. They
  are written from the outside: the scene is read back from the files the application
  saves or exports, never through its own code.
- Screenshots and exported files kept as evidence go to `tests/evidence/`, which git
  ignores.

`E2E_PORT` changes the port of the preview server (4173 by default; the next port is used
too).

## Performance run

```bash
pnpm perf
```

The run loads a reference scene of exactly 200,000 voxels in the production build and
measures, in Chromium with hardware acceleration, the frame rate while orbiting, the time
between an edit and the frame that shows it, the replay, large edits, the automatic save,
the `.glb` export and the memory used, then the same scene in the maquette preview.
Results are printed and written to `perf-results/<label>/`.

The run prints the WebGL renderer it measured: check that it names the graphics card and
not a software renderer. `PERF_PORT` and `PERF_LABEL` change the port and the name of the
results folder.

The thresholds the editor was accepted with, on the machine it was developed on:

| Measure, on the 200,000-voxel scene        | Threshold                    |
| ------------------------------------------ | ---------------------------- |
| Frame rate while orbiting                  | 50 frames per second or more |
| Time for an added or removed voxel to show | Under 50 ms                  |
| `.glb` export                              | Under 10 s                   |

## Blender script

The tests of the import script run inside Blender 5.1, from the root of the repository:

```bash
blender --background --python blender/tests/run_tests.py
```

```bash
blender --background --python blender/tests/acceptance_f6.py
```

The exit code is non-zero if a test fails. On Windows, if `blender` is not on the `PATH`,
use the full path of `blender.exe`.

- `run_tests.py` works on `blender/tests/fixtures/three-steps.glb`, a file written by the
  editor. Do not edit it by hand: regenerate it after a deliberate change of the export
  (see [Operations](/en/operations/#maintenance-scripts)). The unit tests of the editor
  check that the file is up to date.
- `acceptance_f6.py` builds its own files and checks what a user sees: renders,
  visibility at given frames, the position of `VS_Target`, and the state of the Blender
  file after a rejected or repeated import.

Lint and format of the Python code, from the `blender/` folder:

```bash
uvx ruff check .
```

```bash
uvx ruff format --check .
```

## Documentation site

From the `documentation/` folder, the build is the check: it fails on a broken link
between pages.

```bash
pnpm build
```

```bash
pnpm check:translations
```

The second command checks that the English and French pages match: same pages, same
headings in the same order, same code blocks.

The CI workflow and the deployment workflow both run the two commands, after the checks of
the editor. In the deployment workflow, if one fails, nothing is published.
