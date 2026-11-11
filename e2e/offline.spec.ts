/**
 * End-to-end tests of F10 on the production build, with the service worker allowed (the
 * other test files run with service workers blocked): the application is cached on first
 * load and reopens without network on the last scene, whatever the query string of the
 * address, every file of the build is fetched from under the base path, a new version waits until the user accepts it, and the editor
 * still works when the browser offers no storage. The first load, the offline reload and
 * the loading of every file are also watched for refusals of the Content Security Policy
 * of the page, which the other test files cannot see with a service worker.
 *
 * This file runs in two Playwright projects (see `playwright.config.ts`): against the
 * build served at the root of its server, and against the build made for and served
 * under "/voxel-studio/". Pages are therefore opened with addresses relative to the base
 * URL of the project, never with an absolute path.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  expectFooter,
  message,
  readAutosave,
  sortedVoxels,
  type FileVoxel,
} from './acceptance-support';
import { watchPolicyViolations } from './content-security-policy-support';
import { clickAndLeave, countDistinctColors, viewportPoints } from './support';

/** Message shown once the build is cached for the first time. */
const OFFLINE_READY = 'Voxel Studio fonctionne maintenant hors ligne.';

/** Message shown while a new version waits for the user. */
const UPDATE_AVAILABLE = 'Nouvelle version disponible.';

/** Start of the warning shown when the browser offers no storage. */
const AUTOSAVE_DISABLED = 'La sauvegarde automatique est désactivée';

/**
 * Time given to the browser to download a build into its cache or to notice a new
 * service worker, in milliseconds. Both take one or two seconds on an idle machine; the
 * margin covers a machine busy with the rest of the suite.
 */
const SERVICE_WORKER_TIMEOUT_MS = 30_000;

/**
 * Instruction added to the service worker script to make a "next version" of it: the
 * browser installs any script that differs by one byte as a new version. It answers one
 * address, `release`, that no other version knows: a page gets "next" from it only when
 * that version controls the page.
 */
const NEXT_VERSION_INSTRUCTION = `
self.addEventListener('fetch', (event) => {
  if (new URL(event.request.url).pathname.endsWith('/release')) {
    event.respondWith(new Response('next'));
  }
});
`;

/**
 * Address of the application for a project.
 *
 * @param baseURL - Base URL of the Playwright project.
 * @returns The address, ending with the base path: ".../" or ".../voxel-studio/".
 */
function applicationUrl(baseURL: string | undefined): string {
  if (baseURL === undefined) throw new Error('The project has no base URL.');
  return new URL('./', baseURL).href;
}

/**
 * Waits until the 3D view is drawn, after a navigation or a reload.
 *
 * @param page - Page of the test.
 * @returns The canvas of the viewport.
 */
async function drawnCanvas(page: Page): Promise<Locator> {
  const canvas = page.locator('canvas');
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  return canvas;
}

/**
 * Opens the application and waits until the 3D view is drawn.
 *
 * @param page - Page of the test.
 * @param url - Address to open; the base URL of the project by default.
 * @returns The canvas of the viewport.
 */
async function openApplication(page: Page, url = './'): Promise<Locator> {
  await page.goto(url);
  return drawnCanvas(page);
}

/**
 * Lays one voxel in the middle of the view; on a voxel already there, it stacks.
 *
 * @param page - Page of the test.
 * @param canvas - The canvas of the viewport.
 */
async function layVoxel(page: Page, canvas: Locator): Promise<void> {
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
}

/**
 * Lays one voxel at step 1 and one on top of it at step 2.
 *
 * @param page - Page of the test, with the editor open on an empty scene.
 * @param canvas - The canvas of the viewport.
 */
async function buildTwoSteps(page: Page, canvas: Locator): Promise<void> {
  await layVoxel(page, canvas);
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  await page.keyboard.press('n');
  await layVoxel(page, canvas);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
}

/**
 * Waits until the automatic save holds a given number of voxels.
 *
 * @param page - Page of the test, with the application loaded.
 * @param count - Number of voxels expected.
 * @returns The saved voxels, in a stable order.
 */
async function autosavedVoxels(page: Page, count: number): Promise<FileVoxel[]> {
  let voxels: FileVoxel[] = [];
  await expect
    .poll(async () => {
      voxels = (await readAutosave(page))?.project.voxels ?? [];
      return voxels.length;
    })
    .toBe(count);
  return sortedVoxels(voxels);
}

/**
 * Waits until the service worker that caches the build is activated: from then on, the
 * application reloads without network.
 *
 * @param page - Page of the test, with the application loaded.
 */
async function cacheReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const { active } = await navigator.serviceWorker.ready;
    if (active === null || active.state === 'activated') return;
    await new Promise<void>((resolve) => {
      active.addEventListener('statechange', () => {
        if (active.state === 'activated') resolve();
      });
    });
  });
}

/**
 * Cuts the network of the browser, then checks that the cut is real for the page and for
 * the service worker: neither can fetch the service worker script, which is never cached.
 *
 * @param context - Browser context of the test.
 * @param page - Page of the test, with the application loaded.
 */
async function cutNetwork(context: BrowserContext, page: Page): Promise<void> {
  await context.setOffline(true);
  const pageOnline = await page.evaluate(() =>
    fetch('sw.js', { cache: 'no-store' }).then(
      () => true,
      () => false,
    ),
  );
  expect(pageOnline, 'the page still reaches the network').toBe(false);
  for (const worker of context.serviceWorkers()) {
    // In a service worker, `location` is the address of its own script.
    const workerOnline = await worker.evaluate(() =>
      fetch(`${self.location.href}?online`, { cache: 'no-store' }).then(
        () => true,
        () => false,
      ),
    );
    expect(workerOnline, 'the service worker still reaches the network').toBe(false);
  }
}

/** The site under test served at another address, where a new version can be published. */
interface RepublishedSite {
  /** Address of the application on this copy of the site. */
  readonly url: string;
  /** Publishes a next version: from now on the service worker script is a new one. */
  publishNextVersion(): void;
  /** Stops serving the copy. */
  close(): Promise<void>;
}

/**
 * Serves a copy of the site under test on a free local port, by relaying every request
 * to it. The copy is identical until `publishNextVersion` is called; afterwards its
 * service worker script carries {@link NEXT_VERSION_INSTRUCTION}, as after a release.
 *
 * @param siteUrl - Address of the application on the site to copy.
 * @returns The copy; close it at the end of the test.
 */
async function republish(siteUrl: string): Promise<RepublishedSite> {
  let nextVersion = false;
  const server = createServer((request, response) => {
    const relay = async (): Promise<void> => {
      const target = new URL(request.url ?? '/', siteUrl);
      const original = await fetch(target);
      let body = Buffer.from(await original.arrayBuffer());
      if (nextVersion && target.pathname.endsWith('/sw.js')) {
        body = Buffer.concat([body, Buffer.from(NEXT_VERSION_INSTRUCTION)]);
      }
      response.writeHead(original.status, {
        'content-type':
          original.headers.get('content-type') ?? 'application/octet-stream',
      });
      response.end(body);
    };
    relay().catch((error: unknown) => {
      response.writeHead(502).end(String(error));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, 'localhost', resolve);
  });
  // A server listening on a port has an address object, never a pipe name.
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://localhost:${String(port)}${new URL(siteUrl).pathname}`,
    publishNextVersion: () => {
      nextVersion = true;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

/**
 * Asks which version of the service worker controls the page.
 *
 * @param page - Page of the test, with the application loaded.
 * @returns `true` when the page is controlled by the version published by
 *   `publishNextVersion`.
 */
async function controlledByNextVersion(page: Page): Promise<boolean> {
  const answer = await page.evaluate(() =>
    fetch('release').then((response) => response.text()),
  );
  return answer === 'next';
}

test('the application is cached on first load and reopens offline with the last scene', async ({
  page,
  context,
}) => {
  const violations = await watchPolicyViolations(page);
  await page.goto('./');
  // Checked first: the message leaves by itself after a few seconds.
  await expect(message(page, 'status', OFFLINE_READY)).toHaveCount(1, {
    timeout: SERVICE_WORKER_TIMEOUT_MS,
  });
  const canvas = await drawnCanvas(page);
  await buildTwoSteps(page, canvas);
  const saved = await autosavedVoxels(page, 2);

  await cutNetwork(context, page);
  const failed: string[] = [];
  const fromNetwork: string[] = [];
  context.on('requestfailed', (request) => failed.push(request.url()));
  context.on('response', (response) => {
    if (!response.fromServiceWorker()) fromNetwork.push(response.url());
  });
  await page.reload();
  const restoredCanvas = await drawnCanvas(page);

  // The last scene is back: same voxels, same steps.
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  const strip = page.getByRole('listbox', { name: 'Étapes' });
  await expect(strip.getByRole('option')).toHaveCount(2);
  expect(await autosavedVoxels(page, 2)).toEqual(saved);
  // Everything came from the cache, and nothing was missing from it.
  expect(failed).toEqual([]);
  expect(fromNetwork).toEqual([]);
  // The cached page carries the Content Security Policy like the one from the network.
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);

  // The editor is usable offline, and the change is kept for the next offline visit.
  await layVoxel(page, restoredCanvas);
  await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
  await autosavedVoxels(page, 3);
  await page.reload();
  await drawnCanvas(page);
  await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
  // Said once: the message does not come back on later visits.
  await expect(message(page, 'status', OFFLINE_READY)).toHaveCount(0);
  // Registering the service worker, loading from its cache and editing offline: the
  // policy refused nothing.
  expect(violations).toEqual({ events: [], consoleLines: [] });
});

test('an address with a query string, as in a shared link, reopens offline with the last scene', async ({
  page,
  context,
}) => {
  const canvas = await openApplication(page, './?ref=portfolio');
  await buildTwoSteps(page, canvas);
  await autosavedVoxels(page, 2);
  await cacheReady(page);

  await cutNetwork(context, page);
  const failed: string[] = [];
  const fromNetwork: string[] = [];
  context.on('requestfailed', (request) => failed.push(request.url()));
  context.on('response', (response) => {
    if (!response.fromServiceWorker()) fromNetwork.push(response.url());
  });

  // The tab opened from the link is reloaded, then the entry file is asked by name with
  // other parameters, and a fragment: the cached page answers each of them.
  await page.reload();
  await drawnCanvas(page);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  expect(new URL(page.url()).search).toBe('?ref=portfolio');
  for (const address of ['./index.html?x=1', './?ref=portfolio&lang=fr#top']) {
    await page.goto(address);
    await drawnCanvas(page);
    await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  }
  expect(failed).toEqual([]);
  expect(fromNetwork).toEqual([]);
});

test('every file of the build is fetched from under the base path, without failure', async ({
  page,
  context,
  baseURL,
}) => {
  const application = applicationUrl(baseURL);
  const requested: string[] = [];
  const failed: string[] = [];
  const pageErrors: Error[] = [];
  context.on('request', (request) => {
    if (request.url().startsWith('http')) requested.push(request.url());
  });
  context.on('requestfailed', (request) =>
    failed.push(`${request.url()} (${request.failure()?.errorText ?? 'unknown error'})`),
  );
  context.on('response', (response) => {
    if (response.status() >= 400) {
      failed.push(`${response.url()} (HTTP ${String(response.status())})`);
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error));
  const violations = await watchPolicyViolations(page);

  const canvas = await openApplication(page);
  await cacheReady(page);

  // The editor works.
  await layVoxel(page, canvas);
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  expect(pageErrors).toEqual([]);

  // Scripts, styles, icons, manifest and service worker: all found, all under the base.
  expect(failed).toEqual([]);
  expect(requested.filter((url) => !url.startsWith(application))).toEqual([]);
  const basePath = new URL(application).pathname;
  const requestedFiles = requested.map((url) =>
    new URL(url).pathname.slice(basePath.length),
  );
  expect(requestedFiles).toEqual(
    expect.arrayContaining([
      '',
      'sw.js',
      'index.html',
      'manifest.webmanifest',
      'favicon.svg',
      'icons/app-icon.svg',
      'icons/app-icon-192.png',
      'icons/app-icon-512.png',
      expect.stringMatching(/^assets\/index-.+\.js$/),
      expect.stringMatching(/^assets\/three-.+\.js$/),
      expect.stringMatching(/^assets\/vendor-.+\.js$/),
      expect.stringMatching(/^assets\/index-.+\.css$/),
    ]),
  );

  // The service worker controls the base path, and nothing above it.
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  );
  expect(scope).toBe(application);
  // None of these files was refused by the Content Security Policy of the page.
  expect(violations).toEqual({ events: [], consoleLines: [] });
});

test('the web manifest and the icons describe the application under the base path', async ({
  page,
  baseURL,
}) => {
  const application = applicationUrl(baseURL);
  const basePath = new URL(application).pathname;
  await openApplication(page);

  const manifestLink = page.locator('link[rel="manifest"]');
  const manifestUrl = new URL(
    (await manifestLink.getAttribute('href')) ?? '',
    application,
  );
  expect(manifestUrl.href).toBe(`${application}manifest.webmanifest`);
  const manifestResponse = await page.request.get(manifestUrl.href);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    icons: { src: string; sizes: string; type: string }[];
  } & Record<string, unknown>;

  // Colors of the interface, read where the application reads them: the design tokens.
  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      background: style.getPropertyValue('--color-bg').trim(),
      surface: style.getPropertyValue('--color-surface').trim(),
    };
  });
  expect(manifest).toMatchObject({
    name: 'Voxel Studio',
    short_name: 'Voxel Studio',
    lang: 'fr',
    display: 'standalone',
    start_url: basePath,
    scope: basePath,
    background_color: tokens.background,
    theme_color: tokens.surface,
  });

  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(['any', '192x192', '512x512']);
  for (const icon of manifest.icons) {
    const iconUrl = new URL(icon.src, manifestUrl);
    expect(iconUrl.href.startsWith(application), `${icon.src} is under the base`).toBe(
      true,
    );
    const iconResponse = await page.request.get(iconUrl.href);
    expect(iconResponse.ok(), `${icon.src} is served`).toBe(true);
    expect(iconResponse.headers()['content-type']).toContain(icon.type);
    if (icon.type === 'image/png') {
      // Width and height of a PNG image: two 32-bit integers at bytes 16 and 20.
      const image = await iconResponse.body();
      expect(`${String(image.readUInt32BE(16))}x${String(image.readUInt32BE(20))}`).toBe(
        icon.sizes,
      );
    }
  }

  const tabIcon = new URL(
    (await page.locator('link[rel="icon"]').getAttribute('href')) ?? '',
    application,
  );
  expect(tabIcon.href).toBe(`${application}favicon.svg`);
  const tabIconResponse = await page.request.get(tabIcon.href);
  expect(tabIconResponse.ok()).toBe(true);
  expect(tabIconResponse.headers()['content-type']).toContain('image/svg+xml');
});

test('a new version waits for the user, then takes over without losing the scene', async ({
  page,
  baseURL,
}) => {
  const site = await republish(applicationUrl(baseURL));
  try {
    const canvas = await openApplication(page, site.url);
    await buildTwoSteps(page, canvas);
    await autosavedVoxels(page, 2);
    await cacheReady(page);

    // A new version is published; the next visit is still served from the cache.
    site.publishNextVersion();
    let loads = 0;
    page.on('load', () => {
      loads += 1;
    });
    await page.reload();
    const currentCanvas = await drawnCanvas(page);
    const updateMessage = message(page, 'status', UPDATE_AVAILABLE);
    await expect(updateMessage).toBeVisible({ timeout: SERVICE_WORKER_TIMEOUT_MS });
    await expect(page.getByRole('button', { name: 'Recharger' })).toBeVisible();

    // The version in use stays in charge and keeps working: nothing reloaded.
    expect(await controlledByNextVersion(page)).toBe(false);
    await layVoxel(page, currentCanvas);
    await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
    // Saved before going on: what a reload does to an edit made a moment earlier is the
    // business of the automatic save, tested with it (F3.1b).
    await autosavedVoxels(page, 3);
    expect(loads).toBe(1);
    await expect(updateMessage).toBeVisible();

    // The user accepts: one reload, on the new version, with the scene as it was left.
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Recharger' }).click();
    await reloaded;
    await drawnCanvas(page);
    await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
    expect(await controlledByNextVersion(page)).toBe(true);
    await expect(updateMessage).toHaveCount(0);
    expect(loads).toBe(2);
  } finally {
    await site.close();
  }
});

test('without storage nor service worker, the editor works and says the automatic save is off', async ({
  page,
  context,
}) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  // Strict private browsing: the browser offers neither IndexedDB nor service workers.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
  });
  const canvas = await openApplication(page);

  await expect(message(page, 'status', AUTOSAVE_DISABLED)).toHaveCount(1);
  await layVoxel(page, canvas);
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');

  // No offline mode, and nothing said about it: no message, no error.
  expect(context.serviceWorkers()).toEqual([]);
  await expect(message(page, 'status', OFFLINE_READY)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('without storage, the cached application still reopens offline, with the same warning', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  const canvas = await openApplication(page);
  await expect(message(page, 'status', AUTOSAVE_DISABLED)).toHaveCount(1);
  await layVoxel(page, canvas);
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  await cacheReady(page);

  await cutNetwork(context, page);
  await page.reload();
  const offlineCanvas = await drawnCanvas(page);

  // Nothing could be kept: the scene is empty again, and the warning says why.
  await expectFooter(page, 'Étape 1 / 1 · 0 voxel');
  await expect(message(page, 'status', AUTOSAVE_DISABLED)).toHaveCount(1);
  await layVoxel(page, offlineCanvas);
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
});
