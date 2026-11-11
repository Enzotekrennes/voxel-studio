/**
 * Configuration of the performance run (`pnpm perf`): Playwright drives Chromium, with
 * hardware acceleration, against the production build, and runs `perf.spec.ts` only.
 * The end-to-end suite (`playwright.config.ts`) ignores that file.
 *
 * Environment variables, all optional:
 * - `PERF_PORT`: port of the preview server, 4174 by default (the end-to-end suite uses
 *   another one, so both can run on the same machine).
 * - `PERF_LABEL`: name of the folder of `perf-results/` the results are written to,
 *   `latest` by default; use it to keep a run (`before`, `after`).
 *
 * Headless Chromium draws with a software renderer unless told otherwise, which would
 * measure the processor instead of the graphics card: the flags below select the GPU
 * through ANGLE. The run prints the WebGL renderer it measured; check that it names the
 * graphics card. Headless Chromium paces frames at 60 per second whatever the screen:
 * the `gpu-uncapped` project removes that cap to show the margin left.
 */
import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

/** Port of the preview server of the run. */
const PERF_PORT = Number(process.env.PERF_PORT ?? 4174);

/**
 * Folder the run builds the application into: its own, so that it never measures, nor
 * overwrites, the `dist/` of another build. Under `node_modules/.cache`, it is ignored by
 * git and by the linters.
 */
const BUILD_DIRECTORY = 'node_modules/.cache/perf-build';

/** Chromium flags that make headless Chromium draw with the graphics card. */
const GPU_FLAGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];

/** Chromium flags that let frames follow each other without waiting for the screen. */
const UNCAPPED_FLAGS = ['--disable-frame-rate-limit', '--disable-gpu-vsync'];

/** Browser settings shared by the projects. */
const DESKTOP = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: '.',
  testMatch: 'perf.spec.ts',
  // Measurements must not compete with each other for the processor or the GPU.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // Loading and exporting 200 000 voxels several times takes a while.
  timeout: 300_000,
  reporter: 'list',
  outputDir: '../test-results/perf',
  use: {
    baseURL: `http://localhost:${String(PERF_PORT)}`,
    // The production build registers a service worker that downloads the whole build
    // into its cache once the page is loaded, in the middle of the first measurements.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'gpu', use: { ...DESKTOP, launchOptions: { args: GPU_FLAGS } } },
    {
      name: 'gpu-uncapped',
      use: { ...DESKTOP, launchOptions: { args: [...GPU_FLAGS, ...UNCAPPED_FLAGS] } },
    },
  ],
  webServer: {
    command: `pnpm exec vite build --outDir ${BUILD_DIRECTORY} && pnpm exec vite preview --outDir ${BUILD_DIRECTORY} --port ${String(PERF_PORT)} --strictPort`,
    cwd: path.join(import.meta.dirname, '..'),
    url: `http://localhost:${String(PERF_PORT)}`,
    // Never measure a build served by another process.
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
