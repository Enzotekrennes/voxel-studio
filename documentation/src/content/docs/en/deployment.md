---
title: Deployment
description: Publish the editor and this documentation as static sites, on GitHub Pages with the provided workflow or on any host, with the right base paths.
---

The editor is a static site: any host that serves the content of `dist/` works. There is
no server to run and no secret to configure. The provided workflow publishes this
documentation with it, under `docs/`.

## Base path

The address of every script, style and icon, the web manifest and the scope of the
service worker start with the path the site is served under. That path is baked into the
build by the `BASE_PATH` environment variable.

| Site served at                                    | `BASE_PATH`       |
| ------------------------------------------------- | ----------------- |
| The root of its domain                            | `/` (the default) |
| A GitHub Pages project site, under its repository | `/<repository>/`  |

Set it when you build:

```bash
BASE_PATH=/voxel-studio/ pnpm build
```

The value must start and end with `/`; the build stops otherwise. In Git Bash on Windows,
set it in a `.env` file instead: the shell rewrites a variable that starts with `/`.

## GitHub Pages

The repository carries a workflow, `.github/workflows/deploy-pages.yml`, named "Deploy to
GitHub Pages". It builds the editor and this documentation and publishes both as one
site: the editor at `/<repository>/`, the documentation at `/<repository>/docs/`. It
never runs on its own: a push deploys nothing. A push to `main` only starts the CI
workflow, which checks the code and publishes nothing: see
[What is checked automatically](/en/testing/#what-is-checked-automatically).

This project is published that way: the editor at
<https://enzotekrennes.github.io/voxel-studio/>, this documentation at
<https://enzotekrennes.github.io/voxel-studio/docs/>.

### First publication

1. In the repository on GitHub, set `Settings > Pages > Source` to "GitHub Actions".
2. In `Settings > Environments > github-pages`, restrict deployments to the `main`
   branch.
3. In the `Actions` tab, pick "Deploy to GitHub Pages" and choose "Run workflow".
4. Open the published editor, build something, then reload the page with the network
   cut: the editor must open on your scene.
5. With the network back, open `/<repository>/docs/`: the documentation must open in
   English, and its language menu must lead to the French pages.

### What the workflow does

| Step                      | Where            | Command or action                                                                  |
| ------------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| Install                   | Root             | `pnpm install --frozen-lockfile`, with Node.js 24.14.1                             |
| Lint                      | Root             | `pnpm lint`                                                                        |
| Check types               | Root             | `pnpm typecheck`                                                                   |
| Unit tests                | Root             | `pnpm test`                                                                        |
| Build the editor          | Root             | `pnpm build` with `BASE_PATH` set to `/<repository>/`                              |
| Install the documentation | `documentation/` | `pnpm install --frozen-lockfile`                                                   |
| Check the translations    | `documentation/` | `pnpm check:translations`                                                          |
| Build the documentation   | `documentation/` | `pnpm build` with `DOCS_BASE_PATH`, `DOCS_SITE_URL` and `DOCS_REPOSITORY_URL`      |
| Add the documentation     | Root             | Copies `documentation/dist` to `dist/docs`                                         |
| Publish                   | Root             | Uploads `dist/`, editor and documentation together, and deploys it to GitHub Pages |

A failing step stops the workflow before anything is published. That includes the
documentation: a French page that no longer matches its English source, or a broken link
between two pages, blocks the publication of the editor too. The workflow needs no secret:
it uses the temporary token that GitHub Actions provides.

The three variables of the documentation come from the repository the workflow runs in:

| Variable              | Value in the workflow                   |
| --------------------- | --------------------------------------- |
| `DOCS_BASE_PATH`      | `/<repository>/docs/`                   |
| `DOCS_SITE_URL`       | `https://<account>.github.io`           |
| `DOCS_REPOSITORY_URL` | The address of the repository on GitHub |

With a custom domain, the site is served at the root, and three values change in the
workflow: set `BASE_PATH` to `/`, `DOCS_BASE_PATH` to `/docs/` and `DOCS_SITE_URL` to the
address of that domain.

### After a publication

A browser that already visited the site keeps showing the version it has. The next time
the page is loaded with a network, the new version is downloaded in the background and a
message offers to switch: see
[Working offline](/en/guides/saving-and-offline/#working-offline).

## One origin for every site of an account

On GitHub Pages, every project site of one account is served from the same origin,
`<account>.github.io`. Browsers attach storage and offline caches to the origin, not to
the path. The scenes saved by the editor can therefore be read, and its cache changed, by
a script running on any other site of the same account.

- Keep the other sites of the account static and free of third-party scripts.
- Or serve the editor from a domain or a subdomain of its own.

The editor itself limits what its page can load with a Content Security Policy written in
its entry page: only files of the site itself, no inline script, no frame, no form
target. The policy is defined in
[`CONTENT_SECURITY_POLICY_DIRECTIVES`](/en/reference/api/lib/content-security-policy/variables/content_security_policy_directives/).
Because GitHub Pages does not let a site set HTTP headers, the policy is delivered by a
`<meta>` element, which cannot forbid other sites from framing the page.

## Another host

Build with the `BASE_PATH` of the place the site will live at, then upload the content of
`dist/`. The host must serve the files over HTTPS: service workers, and so the offline
mode, need it.

Any resource loaded from another site (font, image, script) is blocked by the Content
Security Policy. Declare it in `src/lib/content-security-policy.ts`, knowingly.

## This documentation site

The documentation is a second static site, built from `documentation/`, with its own
base path, given by `DOCS_BASE_PATH`. On GitHub Pages there is nothing to do by hand: the
workflow builds it and publishes it at `/<repository>/docs/`, next to the editor.

To build it yourself for the same address, for another host or to check a change, run
this from `documentation/`:

```bash
DOCS_BASE_PATH=/voxel-studio/docs/ pnpm build
```

The site is written to `documentation/dist/`. On another host, publish that folder at the
address the base path names.

The documentation is not available offline. The service worker of the editor only caches
the files of the editor and leaves every other address to the network, the pages under
`docs/` included. The documentation loads no third-party script.
