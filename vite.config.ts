/**
 * Build and unit-test configuration. Vite bundles the static single-page app for the
 * base path given by the `BASE_PATH` environment variable ("/" by default), with the
 * third-party code in files of its own. Production builds carry a Content Security Policy
 * in their entry page (`src/lib/content-security-policy.ts`). The PWA plugin adds the web
 * manifest and, in production builds only, the service worker that caches every file of
 * the build so that the app reloads without network; the development server has neither
 * policy nor service worker. Vitest runs the unit and component tests in a simulated
 * browser (jsdom).
 * End-to-end tests are not configured here; see `playwright.config.ts`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// With its extension: Vite warns otherwise, because its next configuration loader hands
// this file to Node as it is, and Node does not guess the extension of a local module
// (hence `allowImportingTsExtensions` in `tsconfig.json`). The module itself rather than
// the index of the feature, which pulls in interface code a Node script cannot load.
import {
  SERVICE_WORKER_FILE,
  resolveBasePath,
} from './src/features/offline/base-path.ts';
import { contentSecurityPolicyPlugin } from './src/lib/content-security-policy.ts';

/** Design tokens: the single source of the colors, including those of the web manifest. */
const TOKENS_FILE = path.join(import.meta.dirname, 'src/styles/tokens.css');

/**
 * Size above which the build warns about a file, in kB after minification (500 by
 * default). Three.js weighs about 595 kB (148 kB compressed) and cannot be loaded later:
 * the 3D view is the first thing displayed. It is kept in a file of its own instead (see
 * `codeSplitting` below), which browsers and the service worker download once and keep
 * from one release to the next. The limit sits just above that file so that the warning
 * still catches the application code, or another dependency, growing out of proportion.
 */
const CHUNK_SIZE_WARNING_LIMIT_KB = 650;

/**
 * Reads a color from the design tokens, so that the web manifest cannot drift from the
 * interface.
 *
 * @param tokens - Content of the tokens stylesheet.
 * @param name - Name of the custom property, for instance `--color-bg`.
 * @returns The color as written in the stylesheet, `#rrggbb`.
 * @throws Error when the token is missing or is not a six-digit hex color; the build
 *   stops with the name of the token.
 */
function readColorToken(tokens: string, name: string): string {
  const color = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(tokens)?.[1];
  if (color === undefined) {
    throw new Error(
      `Cannot build the web manifest: no "${name}: #rrggbb;" declaration in ${TOKENS_FILE}.`,
    );
  }
  return color;
}

export default defineConfig(({ mode }) => {
  // Read from the environment or from a `.env` file; the environment wins.
  const base = resolveBasePath(loadEnv(mode, import.meta.dirname, 'BASE_PATH').BASE_PATH);
  const tokens = readFileSync(TOKENS_FILE, 'utf8');

  return {
    base,
    plugins: [
      react(),
      // Production builds only; the policy and the reason for each directive are in the
      // file of the plugin.
      contentSecurityPolicyPlugin(),
      VitePWA({
        filename: SERVICE_WORKER_FILE,
        // The application registers the service worker itself (`src/features/offline`):
        // the generated one never takes over a running version on its own ("prompt"),
        // and nothing is injected in `index.html` to register it.
        registerType: 'prompt',
        injectRegister: false,
        // The icons are cached with the rest of the build by the pattern below.
        includeManifestIcons: false,
        manifest: {
          name: 'Voxel Studio',
          short_name: 'Voxel Studio',
          // No description rather than the English one of `package.json`, the default.
          description: undefined,
          lang: 'fr',
          display: 'standalone',
          // Page background while the app loads, then the color of its top bar.
          background_color: readColorToken(tokens, '--color-bg'),
          theme_color: readColorToken(tokens, '--color-surface'),
          // Relative to the manifest, so that they follow the base path.
          icons: [
            { src: 'icons/app-icon.svg', sizes: 'any', type: 'image/svg+xml' },
            { src: 'icons/app-icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/app-icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
        workbox: {
          // Every file of the build: nothing is fetched from the network once cached.
          // The plugin lists the manifest itself; the service worker files never are.
          globPatterns: ['**/*'],
          globIgnores: ['manifest.webmanifest'],
          // The cached file answers whatever the query string of the address: the app
          // reads none, and a shared link (".../?ref=portfolio") must open offline like
          // the bare address. By default only `utm_*` and `fbclid` are ignored, and any
          // other parameter sends the request to the network.
          ignoreURLParametersMatching: [/.*/],
          // The app has a single page, cached as such. Without fallback, any other
          // address under the base path (a documentation site in `docs/`, later) is
          // left to the network instead of being answered with the editor.
          navigateFallback: null,
        },
      }),
    ],
    build: {
      chunkSizeWarningLimit: CHUNK_SIZE_WARNING_LIMIT_KB,
      rolldownOptions: {
        output: {
          // Dependencies change far less often than the application: in files of their
          // own, they are not downloaded again by a release that only changes the app.
          // They are still loaded with the page, in parallel with the application code.
          codeSplitting: {
            groups: [
              { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 2 },
              { name: 'vendor', test: /node_modules/, priority: 1 },
            ],
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./vitest.setup.ts'],
      // Unit tests live next to the code; `e2e/` belongs to Playwright.
      include: ['src/**/*.test.{ts,tsx}'],
      // "After" hooks run in the order they are declared instead of the reverse (the
      // default). The setup file declares its hook first: the components a test rendered
      // are unmounted before the top-level hooks of the test file restore the globals,
      // mocks and timers the test replaced, which those components may still call while
      // unmounting.
      sequence: { hooks: 'list' },
    },
  };
});
