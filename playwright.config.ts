/**
 * End-to-end test configuration: Playwright drives Chromium against the production
 * build served by `vite preview`, so the tests exercise what is actually shipped.
 * Unit and component tests are configured in `vite.config.ts`; the performance run in
 * `e2e/perf.config.ts`.
 */
import { defineConfig, devices } from '@playwright/test';

/**
 * Port of the preview server: 4173 unless the `E2E_PORT` environment variable gives
 * another one, for when that port is taken by another run on the same machine.
 */
const PREVIEW_PORT = Number(process.env.E2E_PORT ?? 4173);

/** Whether the run happens on a CI server, where retries and strictness differ. */
const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  // The performance run has its own configuration and command (`pnpm perf`).
  testIgnore: 'perf.spec.ts',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${String(PREVIEW_PORT)}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      // The editor is a desktop tool: 1280 px is the smallest supported verification width.
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: `pnpm build && pnpm preview --port ${String(PREVIEW_PORT)} --strictPort`,
    url: `http://localhost:${String(PREVIEW_PORT)}`,
    // Always start a server of our own: a server already listening on the port could
    // belong to another process and serve another build. The run fails if the port is
    // taken (`--strictPort`); choose another one with `E2E_PORT`.
    reuseExistingServer: false,
    // Covers a cold type-check and build before the server answers.
    timeout: 120_000,
  },
});
