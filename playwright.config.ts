/**
 * End-to-end test configuration: Playwright drives Chromium against the production
 * build served by `vite preview`, so the tests exercise what is actually shipped.
 *
 * Two builds are served. The main one, at the root of its server, is used by every test
 * file. The second one is built for the base path "/voxel-studio/", as on GitHub Pages,
 * into a folder of its own and served on the next port; only the offline tests use it.
 *
 * Service workers are blocked, so that no test depends on a cache, except in the two
 * `offline` projects, which run `offline.spec.ts` once against each build.
 *
 * Unit and component tests are configured in `vite.config.ts`; the performance run in
 * `e2e/perf.config.ts`.
 */
import { defineConfig, devices } from '@playwright/test';

/**
 * Port of the preview server of the main build: 4173 unless the `E2E_PORT` environment
 * variable gives another one, for when that port is taken by another run on the same
 * machine. The server of the second build listens on the port right after it.
 */
const PREVIEW_PORT = Number(process.env.E2E_PORT ?? 4173);

/** Port of the preview server of the build made for {@link SUB_PATH}. */
const SUB_PATH_PORT = PREVIEW_PORT + 1;

/** Base path of the second build: a GitHub Pages project site lives under its name. */
const SUB_PATH = '/voxel-studio/';

/**
 * Folder the second build is written to: its own, so that it never overwrites the
 * `dist/` the main server is serving. Under `node_modules/.cache`, it is ignored by git
 * and by the linters.
 */
const SUB_PATH_BUILD_DIRECTORY = 'node_modules/.cache/e2e-sub-path-build';

/** Test file of the offline mode, the only one that runs with service workers. */
const OFFLINE_TESTS = 'offline.spec.ts';

/** Whether the run happens on a CI server, where retries and strictness differ. */
const isCi = Boolean(process.env.CI);

/**
 * Browser of every project. The editor is a desktop tool: 1280 px is the smallest
 * supported verification width.
 */
const DESKTOP = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };

/** Settings shared by the two preview servers. */
const PREVIEW_SERVER = {
  // Always start a server of our own: a server already listening on the port could
  // belong to another process and serve another build. The run fails if the port is
  // taken (`--strictPort`); choose another one with `E2E_PORT`.
  reuseExistingServer: false,
  // Covers a cold type-check and build before the server answers.
  timeout: 120_000,
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${String(PREVIEW_PORT)}`,
    trace: 'on-first-retry',
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      // The performance run has its own configuration and command (`pnpm perf`).
      testIgnore: ['perf.spec.ts', OFFLINE_TESTS],
      use: DESKTOP,
    },
    {
      name: 'offline',
      testMatch: OFFLINE_TESTS,
      use: { ...DESKTOP, serviceWorkers: 'allow' },
    },
    {
      name: 'offline-sub-path',
      testMatch: OFFLINE_TESTS,
      use: {
        ...DESKTOP,
        serviceWorkers: 'allow',
        baseURL: `http://localhost:${String(SUB_PATH_PORT)}${SUB_PATH}`,
      },
    },
  ],
  webServer: [
    {
      ...PREVIEW_SERVER,
      command: `pnpm build && pnpm preview --port ${String(PREVIEW_PORT)} --strictPort`,
      url: `http://localhost:${String(PREVIEW_PORT)}`,
      // Set explicitly so that a `BASE_PATH` left in a local `.env` file cannot move the
      // build the tests expect at the root.
      env: { BASE_PATH: '/' },
    },
    {
      ...PREVIEW_SERVER,
      command: `pnpm exec vite build --outDir ${SUB_PATH_BUILD_DIRECTORY} && pnpm exec vite preview --outDir ${SUB_PATH_BUILD_DIRECTORY} --port ${String(SUB_PATH_PORT)} --strictPort`,
      url: `http://localhost:${String(SUB_PATH_PORT)}${SUB_PATH}`,
      env: { BASE_PATH: SUB_PATH },
    },
  ],
});
