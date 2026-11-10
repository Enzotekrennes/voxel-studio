/**
 * Build and unit-test configuration: Vite bundles the static single-page app, Vitest
 * runs the unit and component tests in a simulated browser (jsdom).
 * End-to-end tests are not configured here; see `playwright.config.ts`.
 */
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // Unit tests live next to the code; `e2e/` belongs to Playwright.
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
