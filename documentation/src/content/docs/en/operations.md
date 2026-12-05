---
title: Operations
description: What to watch once the editor is published, what to do when something goes wrong, and how to change things without breaking saved scenes.
---

Nothing runs on a server: there is no service to monitor and no alert to receive. Keeping
the editor in good shape comes down to a few periodic checks and a few rules when you
change it.

## Accounts and secrets

| Service                       | Used for                      | Secret                                                                  |
| ----------------------------- | ----------------------------- | ----------------------------------------------------------------------- |
| GitHub (repository and Pages) | Hosting the code and the site | None to manage: the workflows use the temporary token of GitHub Actions |

There is no other service. The `.env` file is optional and holds no secret.

## What to check from time to time

| Check                    | How                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known vulnerabilities    | `pnpm audit`, then update the dependencies                                                                                                                                                |
| Actions of the workflows | They are pinned to the hash of a commit and never update on their own: update the hash and the version comment together, in `ci.yml` and in `deploy-pages.yml` for the actions they share |
| Node.js and pnpm         | Their versions are fixed in the two workflows (Node.js 24.14.1) and in `package.json` (pnpm 12.15.0): change every place together                                                         |

After an update, run the checks of [Tests](/en/testing/) before publishing.

## When something goes wrong

| Symptom                                           | What to do                                                                                                                                                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The editor no longer starts on a saved scene      | Open the address with `?reset` at the end: the editor starts on an empty scene                                                                                                                                                                    |
| An old version is still shown after a publication | Reload the page once, then click "Recharger" in the message "Nouvelle version disponible."                                                                                                                                                        |
| A file is refused when it is opened or imported   | Read the reason in the message; the current scene was not changed                                                                                                                                                                                 |
| "Aperçu maquette" is disabled                     | Its tooltip gives the reason; the editing view and the PNG capture keep working                                                                                                                                                                   |
| A workflow stops at a step of the documentation   | Run `pnpm check:translations` and `pnpm build` in `documentation/` and fix what they report, then push the fix (CI workflow) or run the deployment workflow again; nothing was published                                                          |
| The documentation does not open without a network | This is expected: only the editor works offline                                                                                                                                                                                                   |
| A doubt after a change of the code                | Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm e2e`, then the two Blender test suites. Only the first three also run on GitHub, on every push to `main` and on every pull request: see [Tests](/en/testing/#what-is-checked-automatically) |

[Saving, offline use and privacy](/en/guides/saving-and-offline/) explains the messages of
the automatic save.

## Change without breaking

| You want to change                           | Rule                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Colors, spacing, radii                       | Edit `src/styles/tokens.css` only: no component writes a value of its own                                                            |
| The list of the "Raccourcis" dialog          | Edit `src/features/shell/shell-shortcuts.ts`                                                                                         |
| The application icon                         | Edit `public/icons/app-icon.svg`, then regenerate the PNG icons (below)                                                              |
| The `.glb` export                            | Regenerate the reference file of the Blender tests (below), and raise `GLB_FORMAT_VERSION` when a reader would break                 |
| The `.voxstudio` format                      | It carries a version number: add a migration, do not change the format in place                                                      |
| A resource loaded from another site          | It is blocked by the Content Security Policy: declare it in `src/lib/content-security-policy.ts`, knowingly                          |
| The interface or one of the workflows        | Reread the pages of `documentation/` that describe it, in English then in French, and run `pnpm check:translations`                  |
| The name of the local database or of its key | Do not rename the database `voxel-studio` nor the key `voxel-studio:exit-copy`: the scenes already saved by users would not be found |

## Maintenance scripts

After changing the vector icon, regenerate the PNG icons. The script uses the Chromium
installed for the browser tests.

```bash
node scripts/generate-app-icons.mjs
```

After a deliberate change of the `.glb` export, regenerate the reference file of the
Blender tests:

```bash
pnpm vitest run --config scripts/glb-fixture.vitest.config.mjs
```

Lint and check the format of the Python code with Ruff, from the `blender/` folder:

```bash
uvx ruff check .
```

```bash
uvx ruff format --check .
```

After a change of the docstrings of the Blender script, regenerate its reference page,
from the `documentation/` folder:

```bash
pnpm docs:api
```

That page is committed, and nothing checks that it is up to date. The TypeScript reference
needs no command: every build of the documentation regenerates it.
