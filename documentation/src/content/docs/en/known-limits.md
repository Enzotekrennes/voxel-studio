---
title: Known limits
description: What Voxel Studio does not do, what has not been verified, and where large scenes reach their limits.
---

This page lists what is known not to work, not to be covered, or not to have been
verified.

## Browser and hardware

- The editor is verified in Chromium only, with a graphics card. Firefox, Safari,
  integrated graphics, machines with 8 GB of memory and screens above 60 Hz are not
  verified.
- Without hardware acceleration, the editor is too slow from 50,000 voxels.
- It needs a screen at least 1024 px wide, a mouse and a keyboard. There is no layout for
  phones or tablets.

## Editing

- A scene is only edited on its last build step. Earlier steps cannot be edited.
- Build steps are given by hand; there is no automatic assignment (by height or color).
- The name and the size of a scene cannot be changed after it is created.
- Remplissage is not mirrored by the symmetry.
- There is no axis gizmo in the 3D view.
- The timeline is slow with hundreds of steps.
- Messages can cover the tool hint in a window 1280 px wide.
- The confirmation asked before a file replaces an unsaved scene is the native box of the
  browser.

## Large scenes

The editor is tuned to stay fluid up to about 200,000 voxels. Beyond that:

- a click made while the automatic save is writing can take up to 50 ms to show;
- the safety copy made when the tab is closed no longer fits above about 650,000 voxels;
- a scene above 2.4 million visible faces is refused: see
  [Scenes too heavy to display](/en/guides/saving-and-offline/#scenes-too-heavy-to-display);
- the `.glb` export of a scene at that limit (400,000 isolated voxels) weighs 403 MB and
  needs about 3.2 GB of memory.

## Saving

- With the editor open in two tabs, the last tab that saves overwrites the other, without
  warning.
- A saved scene that cannot be read, or that has an unknown version, is replaced by an
  empty scene at the first change.

## Files

- `.vox` files are tested with generated files, not with files made by MagicaVoxel.
- Only the first model of a `.vox` file is read, and the `.vox` export does not keep the
  build steps.

## Maquette preview

- The sharpness of the shadow changes in steps while the model is being built.
- A pattern can appear on a large model seen from very close.

## Blender script

- A step of more than 256 separate pieces stays one object, with a warning.
- The inside of a closed hollow shape counts as a separate piece.
- The first frame of the animation is empty.
- There is no option to save the `.blend` file.
- The menus of the add-on in the graphical interface and renders with Cycles have not
  been verified by hand.
- Only Blender 5.1 is verified.

## Publication

- The reload with the network cut has not been tried on the published site. The
  automatic browser tests cover it on the same base path, not on the real site.
- The published editor has only been opened in Chromium.
- A session that is open learns about a new version only when the page is reloaded.
- Every site of one GitHub account shares the storage and the offline cache of the
  editor: see
  [One origin for every site of an account](/en/deployment/#one-origin-for-every-site-of-an-account).

## Documentation

- This documentation is not available offline.
- Its "page not found" page is not served by GitHub Pages: on the published site, an
  unknown address under `/docs/` receives the generic 404 page of GitHub Pages, not the
  one of the documentation.
- It is not verified in Firefox nor at phone width.

## Tests

- The cause of the browser tests that failed at the first display is found: the wait for
  the first display of the 3D view was limited to 5 s in the tests, and the first capture
  of a page follows the load of the processor. The editor was not at fault: the view was
  never seen empty.
- This wait is now 15 s, in that place only (`FIRST_PAINT_TIMEOUT_MS` in
  `e2e/support.ts`).
- The original cold start, the first run after the machine had been idle for long, could
  not be reproduced: 15 s is a reasoned margin, not a measured bound.
- Under very heavy load (56 test processes in parallel instead of the default 8), two
  acceptance tests of the first feature (`e2e/acceptance-f1.spec.ts`) go over their time
  limit of 30 s. This has never been seen with the default setting.
- In the unit tests, an `afterEach` written inside a `describe` runs before the rendered
  components are unmounted: see
  [Lint, types and unit tests](/en/testing/#lint-types-and-unit-tests).

## Technical

- The main bundle weighs about 1 MB.
- The browser sources see the Node.js types (`tsconfig.json`).
- On 2026-12-05, after an update of the lint and build tooling, `pnpm audit` at the root
  reports 4 advisories, all moderate and all on one path: `vite-plugin-pwa` →
  `workbox-build` → `glob` 11 (and its `minimatch` 10). These are build tools, absent from
  the published site; `pnpm audit --prod` reports no known vulnerability. The advisories
  on `cross-spawn` (including the critical one) and on `terser` are resolved.
- These 4 advisories remain because `vite-plugin-pwa` 2.0.0 and `workbox-build` 7.4.1 are
  the latest published versions and `workbox-build` asks for `glob` 11, while the fixes
  only exist from `glob` 14.0.6 and `minimatch` 11. Forcing those versions would impose a
  major version jump on a tool that does not declare it. They will close with a plain
  update once `workbox-build` moves to `glob` 14.
- On the same date, `pnpm audit` in `documentation/` still reports 2 moderate advisories
  (`minimatch` 10, asked for by `typedoc` 0.28.20, the latest published version), in the
  build tooling only, for the same reason.
- These figures change over time: run `pnpm audit` and `pnpm audit --prod` again to check
  them.
