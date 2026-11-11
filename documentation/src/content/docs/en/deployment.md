---
title: Deployment
description: Publish the editor as a static site, on GitHub Pages with the provided workflow or on any host, with the right base path.
---

The editor is a static site: any host that serves the content of `dist/` works. There is
no server to run and no secret to configure.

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
GitHub Pages". It never runs on its own: a push deploys nothing.

### First publication

1. In the repository on GitHub, set `Settings > Pages > Source` to "GitHub Actions".
2. In `Settings > Environments > github-pages`, restrict deployments to the `main`
   branch.
3. In the `Actions` tab, pick "Deploy to GitHub Pages" and choose "Run workflow".
4. Open the published editor, build something, then reload the page with the network
   cut: the editor must open on your scene.

### What the workflow does

| Step        | Command or action                                      |
| ----------- | ------------------------------------------------------ |
| Install     | `pnpm install --frozen-lockfile`, with Node.js 24.14.1 |
| Lint        | `pnpm lint`                                            |
| Check types | `pnpm typecheck`                                       |
| Unit tests  | `pnpm test`                                            |
| Build       | `pnpm build` with `BASE_PATH` set to `/<repository>/`  |
| Publish     | Uploads `dist/` and deploys it to GitHub Pages         |

A failing check stops the workflow before anything is published. The workflow needs no
secret: it uses the temporary token that GitHub Actions provides.

With a custom domain, the site is served at the root: set `BASE_PATH` to `/` in the
workflow.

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

The documentation is a second static site, built from `documentation/`. It has its own
base path, given by `DOCS_BASE_PATH`. To serve it under the editor, at
`/<repository>/docs/`:

```bash
DOCS_BASE_PATH=/voxel-studio/docs/ pnpm build
```

Run the command from `documentation/`, then publish the content of `documentation/dist/`
at that address. The service worker of the editor only caches the files of the editor and
leaves every other address to the network, so the documentation is always read online.
The documentation loads no third-party script.
