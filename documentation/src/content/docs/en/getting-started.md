---
title: Getting started
description: Install the dependencies, run the editor locally, build the static site and check your changes.
---

The editor is a static single-page site built with Vite. There is no server and no
database to set up.

To use the editor without installing anything, open the published one:
[Try the editor](https://enzotekrennes.github.io/voxel-studio/).

## Requirements

- [Node.js](https://nodejs.org/) 24
- [pnpm](https://pnpm.io/) 12

The exact versions the project is developed with are 24.14.1 for Node.js and 12.15.0 for
pnpm (field `packageManager` of `package.json`).

## Install

From the root of the repository:

```bash
pnpm install
```

## Run the editor

```bash
pnpm dev
```

The development server prints its address (`http://localhost:5173` by default). It has no
service worker and no Content Security Policy: both are added to production builds only.

## Build the static site

```bash
pnpm build
```

The build checks the types, then writes the site to `dist/`. To serve that build locally:

```bash
pnpm preview
```

## Environment variables

None is required. `.env.example` documents the one read by the build; copy it to `.env`
only to change a value.

| Variable     | Read by                        | Default  | Meaning                                                                                                    |
| ------------ | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `BASE_PATH`  | `pnpm dev`, `build`, `preview` | `/`      | Path the site is served under. Starts and ends with `/`. `/voxel-studio/` for a GitHub Pages project site. |
| `E2E_PORT`   | `pnpm e2e`                     | `4173`   | Port of the preview server of the browser tests. The next port is used too.                                |
| `PERF_PORT`  | `pnpm perf`                    | `4174`   | Port of the preview server of the performance run.                                                         |
| `PERF_LABEL` | `pnpm perf`                    | `latest` | Name of the folder of `perf-results/` the results are written to.                                          |

`BASE_PATH` is validated when the build starts: a value that does not start and end with
`/` stops the build with a message. An empty value counts as not set. See
[Deployment](/en/deployment/) for when to change it.

:::note[Git Bash on Windows]
Git Bash rewrites a variable that starts with `/` into a Windows path. Set `BASE_PATH` in
a `.env` file, or prefix the command with `MSYS_NO_PATHCONV=1`.
:::

## Check your changes

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

These three commands are also run on GitHub: by the CI workflow on every push to `main`
and on every pull request, and by the deployment workflow before it publishes.
[Tests](/en/testing/) describes the browser tests, the performance run and the tests of
the Blender script, which only run on your machine.

## If the editor does not start

The editor restores the scene saved in the browser. If that scene ever keeps it from
starting, add `?reset` at the end of the address: the editor starts on an empty scene
without reading the saved one. See
[Saving, offline use and privacy](/en/guides/saving-and-offline/#start-without-the-saved-scene).

## Build this documentation

The documentation site lives in `documentation/`, with its own dependencies. From that
folder:

```bash
pnpm install
```

```bash
pnpm dev
```

```bash
pnpm build
```

The build writes the site to `documentation/dist/`, regenerates the TypeScript reference
from the comments of `src/` and fails when a link between pages is broken. It needs the
dependencies of the root project to be installed too, because the reference is generated
from the sources of the editor. `documentation/README.md` lists the other commands and
the variables of the site.
