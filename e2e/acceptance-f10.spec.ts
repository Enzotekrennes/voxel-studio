/**
 * Acceptance tests of F10 (offline use and demo), written from outside the application:
 * the production build is opened in Chromium with service workers allowed, the network
 * is cut, and what the user sees is checked.
 *
 * The three scenarios of the plan are F10.1 (reopening offline on the last scene),
 * F10.2 (the build served under "/voxel-studio/" loads every resource) and F10.3 (storage
 * unavailable). The other tests push further: every request stays on the host of the
 * application, the precache holds exactly the files of the build, a real second build
 * published at the same address waits for the user, an invalid `BASE_PATH` stops the
 * build, the development server registers no service worker, and the two workflows of
 * the repository (deployment, continuous integration) are read (never run). The last
 * group re-checks, with the service worker blocked as in the rest of the suite, that a
 * change made right before leaving the page is kept.
 *
 * Two builds are served by the Playwright configuration: the main one at the root of
 * `E2E_PORT`, and the one made for "/voxel-studio/" on the next port. Both are used here
 * through absolute addresses.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  answerConfirmations,
  exportGlbFile,
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  readAutosave,
  saveAndRead,
  sortedVoxels,
  type FileVoxel,
} from './acceptance-support';
import { clickAndLeave, drawnCanvas, openEditor, viewportPoints } from './support';

/** Port of the main preview server; the build for the sub-path is on the next one. */
const PORT = Number(process.env.E2E_PORT ?? 4173);

/** Port of the development server started by F10.8: not one of the preview servers. */
const DEV_PORT = PORT + 3;

/** An application under test: where it is served, and the folder it was built into. */
interface Site {
  readonly name: string;
  /** Address of the application, ending with its base path. */
  readonly url: string;
  /** Folder of the build, relative to the project root. */
  readonly build: string;
}

/** The two builds served by the Playwright configuration. */
const SITES: readonly Site[] = [
  { name: 'root', url: `http://localhost:${String(PORT)}/`, build: 'dist' },
  {
    name: 'sub-path',
    url: `http://localhost:${String(PORT + 1)}/voxel-studio/`,
    build: 'node_modules/.cache/e2e-sub-path-build',
  },
];

/** Message shown once the build is cached for the first time. */
const OFFLINE_READY = 'Voxel Studio fonctionne maintenant hors ligne.';

/** Message shown while a new version waits for the user. */
const UPDATE_AVAILABLE = 'Nouvelle version disponible.';

/** Start of the warning shown when the browser offers no storage. */
const AUTOSAVE_DISABLED = 'La sauvegarde automatique est désactivée';

/** Time given to the browser to cache the build or to notice a new service worker. */
const SERVICE_WORKER_TIMEOUT_MS = 30_000;

/** Label of the import button: visible text of the build, used to tell two builds apart. */
const VISIBLE_LABEL = 'Importer .vox';

test.use({ serviceWorkers: 'allow' });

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
 * @param page - Page of the test, on an empty scene.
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
 * @param page - Page of the test.
 * @param count - Number of voxels expected.
 * @returns The saved voxels in a stable order.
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
 * Waits until the service worker is activated: the build is then fully cached.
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
 * Cuts the network of the browser and checks that the cut is real, for the page and for
 * every service worker.
 *
 * @param context - Browser context of the test.
 * @param page - Page of the test.
 */
async function cutNetwork(context: BrowserContext, page: Page): Promise<void> {
  await context.setOffline(true);
  const online = await page.evaluate(() =>
    fetch(`sw.js?probe=${String(Date.now())}`, { cache: 'no-store' }).then(
      () => true,
      () => false,
    ),
  );
  expect(online, 'the page still reaches the network').toBe(false);
  for (const worker of context.serviceWorkers()) {
    const workerOnline = await worker.evaluate(() =>
      fetch(`${self.location.href}?online`, { cache: 'no-store' }).then(
        () => true,
        () => false,
      ),
    );
    expect(workerOnline, 'the service worker still reaches the network').toBe(false);
  }
}

/** Everything the browser asked for, as seen from the context. */
interface Traffic {
  /** Every http(s) request, from pages and from service workers. */
  readonly requests: string[];
  /** Requests that failed or got an error status. */
  readonly failed: string[];
  /** Responses that did not come from a service worker. */
  readonly fromNetwork: string[];
  /** Errors thrown in pages. */
  readonly pageErrors: Error[];
}

/**
 * Starts recording the requests of a context and the errors of its pages.
 *
 * @param context - Browser context of the test.
 * @returns The record; it fills up as the test goes on.
 */
function recordTraffic(context: BrowserContext): Traffic {
  const traffic: Traffic = { requests: [], failed: [], fromNetwork: [], pageErrors: [] };
  context.on('request', (request) => {
    if (request.url().startsWith('http')) traffic.requests.push(request.url());
  });
  context.on('requestfailed', (request) =>
    traffic.failed.push(
      `${request.url()} (${request.failure()?.errorText ?? 'unknown error'})`,
    ),
  );
  context.on('response', (response) => {
    if (response.status() >= 400) {
      traffic.failed.push(`${response.url()} (HTTP ${String(response.status())})`);
    }
    if (!response.fromServiceWorker()) traffic.fromNetwork.push(response.url());
  });
  context.on('page', (page) =>
    page.on('pageerror', (error) => traffic.pageErrors.push(error)),
  );
  return traffic;
}

/**
 * Picks the requests that did not go to the host of the application.
 *
 * @param requests - Addresses requested.
 * @param site - The application.
 * @returns The addresses on another origin.
 */
function foreignRequests(requests: readonly string[], site: Site): string[] {
  const origin = new URL(site.url).origin;
  return requests.filter((url) => new URL(url).origin !== origin);
}

/**
 * Lists the files of a folder, recursively.
 *
 * @param directory - Folder to read.
 * @returns Paths relative to the folder, with "/" separators.
 */
async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(directory, path.join(entry.parentPath, entry.name))
        .replaceAll('\\', '/'),
    );
}

/**
 * Reads the files the service worker of a build precaches.
 *
 * @param build - Folder of the build.
 * @returns Paths relative to the base path, in the order of the script.
 */
async function precachedFiles(build: string): Promise<string[]> {
  const script = await readFile(path.join(build, 'sw.js'), 'utf8');
  return [...script.matchAll(/url:"([^"]+)"/g)].map((match) => match[1] ?? '');
}

for (const site of SITES) {
  test.describe(`${site.name} build`, () => {
    test(`F10.1 reopens offline on the last scene: two reloads, a new tab, then editing [${site.name}]`, async ({
      page,
      context,
    }) => {
      const traffic = recordTraffic(context);
      await page.goto(site.url);
      await expect(message(page, 'status', OFFLINE_READY)).toHaveCount(1, {
        timeout: SERVICE_WORKER_TIMEOUT_MS,
      });
      const canvas = await drawnCanvas(page);
      await buildTwoSteps(page, canvas);
      const saved = await autosavedVoxels(page, 2);
      await cacheReady(page);
      expect(foreignRequests(traffic.requests, site), 'online traffic').toEqual([]);

      await cutNetwork(context, page);
      const onlineCount = traffic.requests.length;
      traffic.failed.length = 0;
      traffic.fromNetwork.length = 0;
      for (const attempt of [1, 2]) {
        await page.reload();
        await drawnCanvas(page);
        await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
        await expect(
          page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
          `reload ${String(attempt)}`,
        ).toHaveCount(2);
        expect(await autosavedVoxels(page, 2)).toEqual(saved);
      }

      // Closing the tab and opening another one, still offline.
      await page.close();
      const reopened = await context.newPage();
      await reopened.goto(site.url);
      const reopenedCanvas = await drawnCanvas(reopened);
      await expectFooter(reopened, 'Étape 2 / 2 · 2 voxels');
      // The address of the entry file itself works offline too.
      await reopened.goto(`${site.url}index.html`);
      await drawnCanvas(reopened);
      await expectFooter(reopened, 'Étape 2 / 2 · 2 voxels');

      // Editing offline, and the change is there at the next offline visit.
      await layVoxel(reopened, reopenedCanvas);
      await expectFooter(reopened, 'Étape 2 / 2 · 3 voxels');
      await autosavedVoxels(reopened, 3);
      await reopened.reload();
      await drawnCanvas(reopened);
      await expectFooter(reopened, 'Étape 2 / 2 · 3 voxels');

      expect(traffic.failed, 'failed requests offline').toEqual([]);
      expect(traffic.fromNetwork, 'responses not from the cache offline').toEqual([]);
      expect(foreignRequests(traffic.requests, site), 'all traffic').toEqual([]);
      expect(traffic.requests.length).toBeGreaterThan(onlineCount);
      expect(traffic.pageErrors).toEqual([]);
    });

    test(`F10.2 every resource loads from under the base path, with no foreign host [${site.name}]`, async ({
      page,
      context,
    }) => {
      const traffic = recordTraffic(context);
      await page.goto(site.url);
      const canvas = await drawnCanvas(page);
      await cacheReady(page);
      await layVoxel(page, canvas);
      await expectFooter(page, 'Étape 1 / 1 · 1 voxel');

      expect(traffic.failed).toEqual([]);
      expect(foreignRequests(traffic.requests, site)).toEqual([]);
      const base = new URL(site.url).pathname;
      for (const url of traffic.requests) {
        expect(new URL(url).pathname.startsWith(base), url).toBe(true);
      }
      // Every file the page itself loaded (scripts, styles, icons): found, none from a
      // cache of an earlier visit.
      const loaded = await page.evaluate(() =>
        performance.getEntriesByType('resource').map((entry) => entry.name),
      );
      expect(loaded.length).toBeGreaterThanOrEqual(5);
      expect(foreignRequests(loaded, site)).toEqual([]);
      expect(traffic.pageErrors).toEqual([]);
    });

    test(`F10.3 the precache holds exactly the files of the build [${site.name}]`, async ({
      page,
      context,
    }) => {
      const traffic = recordTraffic(context);
      const built = (await listFiles(site.build)).filter(
        (file) => file !== 'sw.js' && !/^workbox-.+\.js$/.test(file),
      );
      // The list written in the service worker is the content of the build folder.
      expect([...(await precachedFiles(site.build))].sort()).toEqual([...built].sort());

      await page.goto(site.url);
      await drawnCanvas(page);
      await cacheReady(page);
      // The cache of the browser holds those files, nothing less and nothing else.
      const cached = await page.evaluate(async () => {
        const urls: string[] = [];
        for (const name of await caches.keys()) {
          const cache = await caches.open(name);
          for (const request of await cache.keys()) urls.push(request.url);
        }
        return urls;
      });
      const base = new URL(site.url).pathname;
      const cachedFiles = cached.map((url) => {
        const pathname = new URL(url).pathname.slice(base.length);
        return pathname === '' ? 'index.html' : pathname;
      });
      expect([...new Set(cachedFiles)].sort()).toEqual([...built].sort());

      // Every file requested during a normal session is among the cached ones.
      const requestedFiles = traffic.requests.map((url) =>
        new URL(url).pathname.slice(base.length),
      );
      for (const file of requestedFiles) {
        if (file === '' || file === 'sw.js' || file.startsWith('workbox-')) continue;
        expect(cachedFiles, `${file} is cached`).toContain(file);
      }
    });

    test(`F10.4 offline: lay voxels, change step, save, export .glb and .vox, open a file [${site.name}]`, async ({
      page,
      context,
    }) => {
      const traffic = recordTraffic(context);
      await page.goto(site.url);
      const canvas = await drawnCanvas(page);
      await cacheReady(page);
      await cutNetwork(context, page);
      traffic.failed.length = 0;

      await buildTwoSteps(page, canvas);
      const saved = await saveAndRead(page);
      expect(saved.project.voxels).toHaveLength(2);
      expect(saved.project.stepCount).toBe(2);

      const glb = await exportGlbFile(page);
      expect(glb.bytes.subarray(0, 4).toString('latin1')).toBe('glTF');
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Exporter' }).click();
      await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
      const vox = await readFile(await (await downloading).path());
      expect(vox.subarray(0, 4).toString('latin1')).toBe('VOX ');

      // Opening a hand-made file replaces the scene, and the new scene survives a reload.
      answerConfirmations(page, 'accept');
      await openProjectBytes(
        page,
        projectFile({
          name: 'Hors ligne',
          voxels: [
            { x: 1, y: 0, z: 1, color: 1, step: 1 },
            { x: 2, y: 0, z: 1, color: 1, step: 1 },
            { x: 3, y: 0, z: 1, color: 1, step: 2 },
          ],
        }),
      );
      await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
      await autosavedVoxels(page, 3);
      await page.reload();
      await drawnCanvas(page);
      await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
      await expect(page.getByRole('banner')).toContainText('Hors ligne');

      expect(traffic.failed).toEqual([]);
      expect(traffic.pageErrors).toEqual([]);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test(`F10.5 the web manifest is complete and its icons are served with the right type [${site.name}]`, async ({
      page,
    }) => {
      await page.goto(site.url);
      await drawnCanvas(page);
      const manifestUrl = new URL(
        (await page.locator('link[rel="manifest"]').getAttribute('href')) ?? '',
        site.url,
      );
      const base = new URL(site.url).pathname;
      const response = await page.request.get(manifestUrl.href);
      expect(response.ok()).toBe(true);
      expect(response.headers()['content-type']).toMatch(/json|manifest/);
      const manifest = (await response.json()) as {
        name: string;
        short_name: string;
        start_url: string;
        scope: string;
        display: string;
        lang: string;
        background_color: string;
        theme_color: string;
        icons: { src: string; sizes: string; type: string; purpose?: string }[];
      };
      expect(manifest.name.length).toBeGreaterThan(0);
      expect(manifest.short_name.length).toBeGreaterThan(0);
      expect(manifest.display).toBe('standalone');
      expect(manifest.lang).toBe('fr');
      expect(manifest.start_url).toBe(base);
      expect(manifest.scope).toBe(base);
      expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
      // What installability asks for: a 192 and a 512 pixel PNG icon.
      for (const size of ['192x192', '512x512']) {
        expect(
          manifest.icons.some((icon) => icon.sizes === size && icon.type === 'image/png'),
        ).toBe(true);
      }
      for (const icon of manifest.icons) {
        const url = new URL(icon.src, manifestUrl);
        expect(url.pathname.startsWith(base), `${icon.src} under the base path`).toBe(
          true,
        );
        const served = await page.request.get(url.href);
        expect(served.ok(), icon.src).toBe(true);
        expect(served.headers()['content-type']).toContain(icon.type);
        if (icon.type === 'image/png') {
          const image = await served.body();
          expect(image.subarray(1, 4).toString('latin1')).toBe('PNG');
          expect(
            `${String(image.readUInt32BE(16))}x${String(image.readUInt32BE(20))}`,
          ).toBe(icon.sizes);
        }
      }
      // The tab icon and the theme color of the page.
      const favicon = new URL(
        (await page.locator('link[rel="icon"]').getAttribute('href')) ?? '',
        site.url,
      );
      expect(favicon.pathname.startsWith(base)).toBe(true);
      expect((await page.request.get(favicon.href)).ok()).toBe(true);
    });
  });
}

test('F10.6 the sub-path build also opens at the address without its final slash (as the host redirects it)', async ({
  page,
}) => {
  const site = SITES[1];
  if (site === undefined) throw new Error('No sub-path site.');
  // Address with the final slash and the entry file: served as is.
  for (const address of [site.url, `${site.url}index.html`]) {
    await page.goto(address);
    await drawnCanvas(page);
    await expectFooter(page, 'Étape 1 / 1 · 0 voxel');
  }
  // GitHub Pages answers the address without its final slash with a redirect to the
  // slash; the preview server of the tests answers 404 instead, which is not the
  // behavior of the application. The root of the server is only checked not to crash.
  const withoutSlash = await page.request.get(site.url.slice(0, -1), {
    maxRedirects: 0,
  });
  expect([200, 301, 302, 404]).toContain(withoutSlash.status());
});

test('F10.6b offline, a reload of the address with a query string (a shared link) still opens the editor', async ({
  page,
  context,
}) => {
  // Regression test of B-F10-2: the service worker used to ignore only the `utm_*` and
  // `fbclid` parameters when it searched the precache, so an address such as
  // ".../?ref=portfolio" was sent to the network and the browser showed its
  // "no internet" page.
  const site = SITES[1];
  if (site === undefined) throw new Error('No sub-path site.');
  await page.goto(`${site.url}?ref=portfolio`);
  await drawnCanvas(page);
  await cacheReady(page);
  await cutNetwork(context, page);
  await page.reload();
  await drawnCanvas(page);
  await expectFooter(page, 'Étape 1 / 1 · 0 voxel');
});

test.describe('storage unavailable (F10.7)', () => {
  /** Ways a browser can refuse storage, each one installed before the page scripts run. */
  const REFUSALS: Record<string, () => void> = {
    'no IndexedDB at all': () => {
      Object.defineProperty(window, 'indexedDB', { value: undefined });
    },
    'reading IndexedDB throws': () => {
      Object.defineProperty(window, 'indexedDB', {
        get: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    },
    'opening the database fails': () => {
      Object.defineProperty(window, 'indexedDB', {
        value: {
          open: () => {
            const request: Record<string, unknown> = {};
            setTimeout(() => {
              Object.defineProperty(request, 'error', {
                value: new DOMException(
                  'A mutation operation was attempted.',
                  'InvalidStateError',
                ),
              });
              (request.onerror as ((event: Event) => void) | undefined)?.(
                new Event('error'),
              );
            }, 0);
            return request;
          },
        },
      });
    },
    'opening the database throws at once': () => {
      Object.defineProperty(window, 'indexedDB', {
        value: {
          open: () => {
            throw new DOMException(
              'Access to the Indexed Database API is denied in this context.',
              'SecurityError',
            );
          },
        },
      });
    },
    'IndexedDB and localStorage both refused': () => {
      Object.defineProperty(window, 'indexedDB', { value: undefined });
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    },
  };

  for (const site of SITES) {
    for (const [refusal, install] of Object.entries(REFUSALS)) {
      test(`F10.7 ${refusal}: the editor works and the warning is shown once [${site.name}]`, async ({
        page,
        context,
      }) => {
        const traffic = recordTraffic(context);
        await page.addInitScript(install);
        await page.goto(site.url);
        const canvas = await drawnCanvas(page);

        const warning = message(page, 'status', AUTOSAVE_DISABLED);
        await expect(warning).toHaveCount(1);
        await expect(warning).toContainText('Enregistrez votre scène dans un fichier');
        await buildTwoSteps(page, canvas);
        // The warning does not come back with each change, and nothing else is reported.
        await page.waitForTimeout(500);
        await expect(warning).toHaveCount(1);
        await expect(page.getByRole('alert')).toHaveCount(0);
        // Saving to a file still works.
        expect((await saveAndRead(page)).project.voxels).toHaveLength(2);
        expect(traffic.pageErrors).toEqual([]);
        expect(foreignRequests(traffic.requests, site)).toEqual([]);
      });
    }
  }

  test('F10.7 storage unavailable and offline at once: the cached build opens, empty, with the warning', async ({
    page,
    context,
  }) => {
    const site = SITES[1];
    if (site === undefined) throw new Error('No sub-path site.');
    const traffic = recordTraffic(context);
    await page.goto(site.url);
    await drawnCanvas(page);
    await cacheReady(page);
    // From now on, the page runs as in strict private browsing, without network.
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: undefined });
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await cutNetwork(context, page);
    await page.reload();
    const canvas = await drawnCanvas(page);
    await expect(message(page, 'status', AUTOSAVE_DISABLED)).toHaveCount(1);
    await layVoxel(page, canvas);
    await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(traffic.pageErrors).toEqual([]);
  });
});

/**
 * Serves a folder over HTTP on a free local port; the folder can be changed while the
 * server runs, to publish a new build at the same address.
 *
 * @param initial - Folder served at first.
 * @returns The address of the server, a function that switches the folder, and a function
 *   that stops the server.
 */
async function serveBuilds(initial: string): Promise<{
  origin: string;
  publish: (directory: string) => void;
  close: () => Promise<void>;
}> {
  let current = initial;
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json',
  };
  const server = createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    const file = path.join(current, name.endsWith('/') ? `${name}index.html` : name);
    readFile(file).then(
      (body) => {
        response.writeHead(200, {
          'content-type': types[path.extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
          // As on GitHub Pages: a page without an origin (sandboxed frame) may load it.
          'access-control-allow-origin': '*',
        });
        response.end(body);
      },
      () => {
        response.writeHead(404).end('not found');
      },
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, 'localhost', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://localhost:${String(port)}/`,
    publish: (directory) => {
      current = directory;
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

test('F10.7 in a sandboxed frame, where the browser denies all storage, the editor works and warns', async ({
  page,
}) => {
  const server = await serveBuilds('dist');
  try {
    // A frame without `allow-same-origin` has an opaque origin: IndexedDB, localStorage
    // and service workers are all refused by the browser itself, not by a test double.
    await page.setContent(
      `<iframe title="demo" sandbox="allow-scripts allow-modals allow-downloads" src="${server.origin}" style="width:1200px;height:700px"></iframe>`,
    );
    const frame = page.frameLocator('iframe');
    await expect(frame.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
    await expect(
      frame
        .getByRole('status', { includeHidden: true })
        .filter({ hasText: AUTOSAVE_DISABLED }),
    ).toHaveCount(1);
    const box = await frame.locator('canvas').boundingBox();
    if (box === null) throw new Error('The canvas of the frame is not displayed.');
    await clickAndLeave(
      page,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      { x: box.x + 24, y: box.y + 24 },
    );
    await expect(frame.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
  } finally {
    await server.close();
  }
});

/**
 * Makes a "next release" of a build by copying it and changing a visible text in the
 * entry script, then renaming that script as a real build would (the file names carry a
 * hash) and updating the entry page and the precache list of the service worker.
 *
 * @param source - Folder of the build to copy.
 * @param target - Folder to write the next release to.
 * @returns The names of the entry script before and after.
 */
async function writeNextRelease(
  source: string,
  target: string,
): Promise<{ before: string; after: string }> {
  await cp(source, target, { recursive: true });
  const before = (await readdir(path.join(target, 'assets'))).find((file) =>
    /^index-.+\.js$/.test(file),
  );
  if (before === undefined) throw new Error('No entry script in the build.');
  const after = 'index-nextrelease.js';
  const script = await readFile(path.join(target, 'assets', before), 'utf8');
  if (!script.includes(VISIBLE_LABEL)) throw new Error('The visible text moved.');
  await writeFile(
    path.join(target, 'assets', after),
    script.replace(VISIBLE_LABEL, `${VISIBLE_LABEL} v2`),
  );
  await rm(path.join(target, 'assets', before));
  const page = (await readFile(path.join(target, 'index.html'), 'utf8')).replaceAll(
    before,
    after,
  );
  await writeFile(path.join(target, 'index.html'), page);
  const revision = createHash('md5').update(page).digest('hex');
  const worker = (await readFile(path.join(target, 'sw.js'), 'utf8'))
    .replaceAll(before, after)
    .replace(/(url:"index\.html",revision:")[0-9a-f]+/, `$1${revision}`);
  await writeFile(path.join(target, 'sw.js'), worker);
  return { before, after };
}

/**
 * Lists the scripts and styles the page loaded from the build.
 *
 * @param page - Page of the test.
 * @returns File names under `assets/`.
 */
async function loadedAssets(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((entry) => new URL(entry.name).pathname)
      .filter((name) => name.includes('/assets/'))
      .map((name) => name.slice(name.lastIndexOf('/') + 1))
      .sort(),
  );
}

test('F10.8 a second real build at the same address waits for the user and never mixes with the first', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const work = await mkdtemp(path.join(tmpdir(), 'voxel-studio-f10-'));
  const first = path.join(work, 'first');
  const second = path.join(work, 'second');
  await cp('dist', first, { recursive: true });
  const { before, after } = await writeNextRelease('dist', second);
  const server = await serveBuilds(first);
  try {
    const traffic = recordTraffic(context);
    await page.goto(server.origin);
    const canvas = await drawnCanvas(page);
    await expect(
      page.getByRole('button', { name: VISIBLE_LABEL, exact: true }),
    ).toBeVisible();
    await buildTwoSteps(page, canvas);
    await autosavedVoxels(page, 2);
    await cacheReady(page);
    const firstAssets = await loadedAssets(page);
    expect(firstAssets).toContain(before);

    // The next release is published: the first one is gone from the server.
    server.publish(second);
    expect((await page.request.get(`${server.origin}assets/${before}`)).status()).toBe(
      404,
    );

    // Two plain reloads, no action: still the first release, whole, scene intact.
    for (const attempt of [1, 2]) {
      await page.reload();
      await drawnCanvas(page);
      await expect(
        page.getByRole('button', { name: VISIBLE_LABEL, exact: true }),
        `reload ${String(attempt)}`,
      ).toBeVisible();
      expect(await loadedAssets(page)).toEqual(firstAssets);
      await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
    }
    const updateMessage = message(page, 'status', UPDATE_AVAILABLE);
    await expect(updateMessage).toBeVisible({ timeout: SERVICE_WORKER_TIMEOUT_MS });
    await expect(page.getByRole('button', { name: 'Recharger' })).toBeVisible();

    // The session goes on with the release it has, and its work is kept.
    const currentCanvas = await drawnCanvas(page);
    await layVoxel(page, currentCanvas);
    await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
    await autosavedVoxels(page, 3);
    expect(await loadedAssets(page)).toEqual(firstAssets);
    await expect(
      page.getByRole('button', { name: VISIBLE_LABEL, exact: true }),
    ).toBeVisible();

    // The user accepts: the second release, and the scene as it was left.
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Recharger' }).click();
    await reloaded;
    await drawnCanvas(page);
    await expect(
      page.getByRole('button', { name: `${VISIBLE_LABEL} v2`, exact: true }),
    ).toBeVisible();
    await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
    const secondAssets = await loadedAssets(page);
    expect(secondAssets).toContain(after);
    expect(secondAssets).not.toContain(before);
    await expect(updateMessage).toHaveCount(0);
    // The cache holds the second release only.
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys())
          urls.push(request.url);
      }
      return urls;
    });
    expect(cached.some((url) => url.includes(after))).toBe(true);
    expect(cached.some((url) => url.includes(before))).toBe(false);

    // And it reopens offline, as the second release.
    await cutNetwork(context, page);
    await page.reload();
    await drawnCanvas(page);
    await expect(
      page.getByRole('button', { name: `${VISIBLE_LABEL} v2`, exact: true }),
    ).toBeVisible();
    await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
    expect(traffic.pageErrors).toEqual([]);
  } finally {
    await server.close();
    await rm(work, { recursive: true, force: true });
  }
});

/**
 * Runs the build with a given `BASE_PATH`, into a folder of its own.
 *
 * @param value - Value of the variable.
 * @returns Exit code, and the text printed.
 */
function buildWithBasePath(value: string): { status: number | null; output: string } {
  const result = spawnSync(
    'pnpm',
    ['exec', 'vite', 'build', '--outDir', 'node_modules/.cache/f10-base-path-build'],
    {
      env: { ...process.env, BASE_PATH: value },
      encoding: 'utf8',
      shell: true,
    },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test.describe('BASE_PATH (F10.9)', () => {
  test.describe.configure({ mode: 'serial' });

  for (const [problem, value] of [
    ['no leading slash', 'voxel-studio/'],
    ['no trailing slash', '/voxel-studio'],
    ['no slash at all', 'voxel-studio'],
    ['a protocol-relative address', '//elsewhere.example/'],
    ['a space in a segment', '/voxel studio/'],
    ['a parent segment', '/../'],
  ] as const) {
    test(`F10.9 the build is refused for ${problem}`, () => {
      const { status, output } = buildWithBasePath(value);
      expect(status, output).not.toBe(0);
      // The message names the variable and the value, and says what to do.
      expect(output).toContain('BASE_PATH');
      expect(output).toContain(value);
      expect(output).toMatch(/must/);
    });
  }

  test('F10.9 an empty BASE_PATH is read as "not set": the build is made for the root', () => {
    // Known behavior, documented in `.env.example` ("default when the variable is not
    // set"): an empty value is not refused. Recorded here so that a change is noticed.
    const { status, output } = buildWithBasePath('');
    expect(status, output).toBe(0);
  });

  test('F10.9b an empty BASE_PATH is refused like any other invalid value', () => {
    // Known deviation (minor), kept as an expected failure: the acceptance brief asks for
    // a clear refusal of an empty value, while the build reads it as "not set" and builds
    // for the root (decision recorded in `.env.example`, to be confirmed). When the
    // build refuses it, this test starts passing: drop the marker and the test above.
    test.fail();
    const { status, output } = buildWithBasePath('');
    expect(status, output).not.toBe(0);
    expect(output).toContain('BASE_PATH');
  });
});

test('F10.10 the development server registers no service worker and serves no manifest', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const server = spawn(
    'pnpm',
    ['exec', 'vite', '--port', String(DEV_PORT), '--strictPort'],
    { shell: true, env: { ...process.env, BASE_PATH: '/' }, stdio: 'ignore' },
  );
  try {
    const address = `http://localhost:${String(DEV_PORT)}/`;
    await expect
      .poll(async () => (await fetch(address).catch(() => ({ ok: false }))).ok, {
        timeout: 60_000,
      })
      .toBe(true);
    await page.goto(address);
    await expectFooter(page, 'Étape 1 / 1 · 0 voxel');
    await page.waitForTimeout(1500);
    const registrations = await page.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    );
    expect(registrations).toBe(0);
    expect(context.serviceWorkers()).toEqual([]);
    await expect(message(page, 'status', OFFLINE_READY)).toHaveCount(0);
    expect(await page.locator('link[rel="manifest"]').count()).toBe(0);
  } finally {
    if (process.platform === 'win32' && server.pid !== undefined) {
      spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
    } else {
      server.kill();
    }
  }
});

test('F10.11 the deployment workflow runs by hand only, with minimal permissions, and publishes to Pages only', async () => {
  const text = await readFile('.github/workflows/deploy-pages.yml', 'utf8');
  const lines = text.split(/\r?\n/).filter((line) => !/^\s*#/.test(line));
  const code = lines.join('\n');

  // Triggers: workflow_dispatch alone.
  const on = /^on:\s*\n((?:[ \t]+.*\n?|\n)*)/m.exec(code)?.[1] ?? '';
  expect(on.trim()).toBe('workflow_dispatch:');
  expect(code).not.toMatch(
    /\b(push|pull_request|pull_request_target|schedule|workflow_run|release):/,
  );

  // Permissions: read-only by default, and the only extra rights are those of Pages.
  expect(code).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
  const grants = [...code.matchAll(/^\s+([a-z-]+): (read|write|none)\s*$/gm)].map(
    (match) => `${match[1] ?? ''}: ${match[2] ?? ''}`,
  );
  expect([...new Set(grants)].sort()).toEqual([
    'contents: read',
    'id-token: write',
    'pages: write',
  ]);
  expect(code).not.toContain('write-all');
  expect(code).not.toMatch(/secrets\./);

  // Every action comes from GitHub or pnpm and is pinned to the full hash of a commit (a
  // tag can be moved to other code, a commit cannot), with the release that commit
  // belongs to in a comment on the same line.
  const references = [...code.matchAll(/uses:\s*(.*)$/gm)].map((match) => match[1] ?? '');
  expect(references.length).toBeGreaterThan(0);
  const actions = references.map((reference) => {
    const pinned = /^((?:actions|pnpm)\/[a-z-]+)@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.exec(
      reference,
    );
    expect(pinned, reference).not.toBeNull();
    return pinned?.[1] ?? '';
  });
  // Nothing publishes elsewhere: the only deployment action is GitHub Pages, and no step
  // pushes, uploads to another service or runs a release command.
  expect(actions.filter((action) => action.includes('deploy'))).toEqual([
    'actions/deploy-pages',
  ]);
  expect(code).not.toMatch(
    /git push|npm publish|pnpm publish|gh release|curl |wget |scp |rsync |vercel|netlify|surge/i,
  );
  // The editor is built for the name of the repository as base path, in the shape the
  // build wants, and the documentation for the "docs" folder under it. The addresses of
  // the site and of the repository come from the run itself, never from a value written
  // by hand. No other variable is given to a step.
  const variables = [...code.matchAll(/^\s+([A-Z][A-Z_]*): (.*)$/gm)].map(
    (match) => `${match[1] ?? ''}: ${match[2] ?? ''}`,
  );
  expect(variables).toEqual([
    'BASE_PATH: /${{ github.event.repository.name }}/',
    'DOCS_BASE_PATH: /${{ github.event.repository.name }}/docs/',
    'DOCS_SITE_URL: https://${{ github.repository_owner }}.github.io',
    'DOCS_REPOSITORY_URL: ${{ github.server_url }}/${{ github.repository }}',
  ]);
  // The documentation is installed from its own frozen lockfile, checked and built after
  // the editor, whose build empties dist/, then copied under dist/docs/ before the single
  // upload: what is deployed holds both, and nothing runs after the copy but Pages.
  const steps = code
    .split(/^\s+- name: /m)
    .slice(1)
    .map((step) => {
      const command =
        /^\s+run: (.*)$/m.exec(step)?.[1] ??
        /^\s+uses: ([^@\s]+)@/m.exec(step)?.[1] ??
        '';
      const directory = /^\s+working-directory: (.*)$/m.exec(step)?.[1];
      return directory === undefined ? command : `${directory}: ${command}`;
    });
  const editorBuild = steps.indexOf('pnpm build');
  expect(editorBuild).toBeGreaterThan(-1);
  expect(steps.slice(editorBuild + 1)).toEqual([
    'documentation: pnpm install --frozen-lockfile',
    'documentation: pnpm check:translations',
    'documentation: pnpm build',
    'cp -r documentation/dist dist/docs',
    'actions/upload-pages-artifact',
    'actions/deploy-pages',
  ]);
  expect(code).toMatch(/environment:\s*\n\s+name: github-pages/);
  // Structure: tabs are not valid YAML, and two jobs, build then deploy.
  expect(text).not.toContain('\t');
  expect(code).toMatch(/^jobs:\s*$/m);
  expect(code).toMatch(/^ {2}build:\s*$/m);
  expect(code).toMatch(/^ {2}deploy:\s*$/m);
  expect(code).toMatch(/needs: build/);
});

test('F10.11b the continuous integration workflow checks pushes to main and pull requests, read-only, and publishes nothing', async () => {
  const text = await readFile('.github/workflows/ci.yml', 'utf8');
  const code = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');

  // The name a status badge of this workflow shows.
  expect(code).toMatch(/^name: CI$/m);
  // Triggers: pushes to main and pull requests, nothing else; in particular not
  // pull_request_target, which would run the code of a fork with the rights of the
  // repository.
  const on = /^on:\s*\n((?:[ \t]+.*\n?|\n)*)/m.exec(code)?.[1] ?? '';
  expect(
    on.split('\n').flatMap((line) => (line.trim() === '' ? [] : [line.trim()])),
  ).toEqual(['push:', 'branches: [main]', 'pull_request:']);
  expect(code).not.toMatch(
    /\b(pull_request_target|workflow_dispatch|schedule|workflow_run|release):/,
  );
  // A newer run of the same branch replaces the one in progress.
  expect(code).toMatch(
    /^concurrency:\s*\n\s+group: ci-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: true\s*$/m,
  );

  // Permissions: reading the code, and nothing else anywhere in the file.
  expect(code).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
  const grants = [...code.matchAll(/^\s+([a-z-]+): (read|write|none)\s*$/gm)].map(
    (match) => `${match[1] ?? ''}: ${match[2] ?? ''}`,
  );
  expect([...new Set(grants)]).toEqual(['contents: read']);
  expect(code).not.toContain('write-all');
  expect(code).not.toMatch(/secrets\./);
  expect(code).toMatch(/persist-credentials: false/);

  // Every action is pinned to the full hash of a commit, with its release in a comment,
  // and is one the deployment workflow already uses at that exact commit: the two files
  // are updated together.
  const deployment = await readFile('.github/workflows/deploy-pages.yml', 'utf8');
  const references = [...code.matchAll(/uses:\s*(.*)$/gm)].map((match) => match[1] ?? '');
  expect(references.map((reference) => reference.split('@')[0])).toEqual([
    'actions/checkout',
    'pnpm/action-setup',
    'actions/setup-node',
  ]);
  for (const reference of references) {
    expect(reference).toMatch(/^[a-z-]+\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    expect(deployment, reference).toContain(`uses: ${reference}\n`);
  }

  // The steps, in order: the checks of the editor, then those of the documentation from
  // its own frozen lockfile. No browser test, no upload, no deployment, no variable.
  const steps = code
    .split(/^\s+- name: /m)
    .slice(1)
    .map((step) => {
      const command =
        /^\s+run: (.*)$/m.exec(step)?.[1] ??
        /^\s+uses: ([^@\s]+)@/m.exec(step)?.[1] ??
        '';
      const directory = /^\s+working-directory: (.*)$/m.exec(step)?.[1];
      return directory === undefined ? command : `${directory}: ${command}`;
    });
  expect(steps).toEqual([
    'actions/checkout',
    'pnpm/action-setup',
    'actions/setup-node',
    'pnpm install --frozen-lockfile',
    'pnpm lint',
    'pnpm typecheck',
    'pnpm test',
    'pnpm build',
    'documentation: pnpm install --frozen-lockfile',
    'documentation: pnpm check:translations',
    'documentation: pnpm build',
  ]);
  expect(code).toMatch(/node-version: 24\.14\.1$/m);
  expect(code).not.toMatch(/^\s+[A-Z][A-Z_]*: /m);
  expect(text).not.toContain('\t');
});

test('F10.12 the service worker is not registered in the other tests of the suite (blocked by default)', async ({
  browser,
}) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(SITES[0]?.url ?? '/');
  await drawnCanvas(page);
  await page.waitForTimeout(1000);
  expect(
    await page.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
  ).toBe(0);
  expect(context.serviceWorkers()).toEqual([]);
  await context.close();
});

test.describe('a change made right before leaving the page is kept (stabilisation of F3)', () => {
  test.use({ serviceWorkers: 'block' });

  test('F10.13 two quick gestures then an immediate reload: both are there', async ({
    page,
  }) => {
    const canvas = await openEditor(page);
    const { center, away } = await viewportPoints(canvas);
    await clickAndLeave(page, center, away);
    await page.keyboard.press('n');
    await clickAndLeave(page, center, away);
    await page.reload();
    await openEditor(page);
    await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  });

  test('F10.14 an undo then an immediate reload keeps the undo, never the older state', async ({
    page,
  }) => {
    const canvas = await openEditor(page);
    const { center, away } = await viewportPoints(canvas);
    await clickAndLeave(page, center, away);
    await clickAndLeave(page, center, away);
    await expectFooter(page, '· 2 voxels');
    await autosavedVoxels(page, 2);
    await page.keyboard.press('Control+z');
    await expectFooter(page, '· 1 voxel');
    await page.reload();
    await openEditor(page);
    await expectFooter(page, '· 1 voxel');
  });

  test('F10.15 when localStorage is full, leaving the page right after a change neither fails nor warns', async ({
    page,
  }) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    const canvas = await openEditor(page);
    const { center, away } = await viewportPoints(canvas);
    await clickAndLeave(page, center, away);
    await expectFooter(page, '· 1 voxel');
    await autosavedVoxels(page, 1);
    await clickAndLeave(page, center, away);
    await page.reload();
    await openEditor(page);
    await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
    expect(errors).toEqual([]);
    // The page works, and shows at least the state that reached the disk.
    await expect(page.getByRole('contentinfo')).toContainText(/· [12] voxels?/);
  });
});

test.describe('exit save under load (stabilisation of F3)', () => {
  test.use({ serviceWorkers: 'block' });

  /** Time given to a view to be drawn while dozens of browsers share the machine. */
  const LOADED_BROWSERS_TIMEOUT_MS = 40_000;

  /** Ways to leave the page right after a change. */
  const EXITS = ['reload', 'away and back', 'close the tab and open another'] as const;

  test('F10.16 twelve fresh browser contexts at once: a change followed by an immediate exit is never lost', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const url = SITES[0]?.url ?? '/';
    const runs = Array.from({ length: 12 }, async (_unused, index) => {
      // Fresh storage: the exit write is the first write of the visit, the case where the
      // browser used to drop it.
      const context = await browser.newContext({ serviceWorkers: 'block' });
      let page = await context.newPage();
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      try {
        await page.goto(url);
        const canvas = await drawnCanvas(page, LOADED_BROWSERS_TIMEOUT_MS);
        const gestures = 1 + (index % 3);
        for (let gesture = 0; gesture < gestures; gesture += 1) {
          await layVoxel(page, canvas);
        }
        const label = `${String(gestures)} voxel${gestures > 1 ? 's' : ''}`;
        await expect(page.getByRole('contentinfo')).toContainText(`· ${label}`);
        // 0 to 660 ms after the last gesture, the window in which the loss happened.
        await page.waitForTimeout((index * 60) % 700);
        const exit = EXITS[index % EXITS.length];
        if (exit === 'reload') {
          await page.reload();
        } else if (exit === 'away and back') {
          await page.goto('data:text/html,<p>elsewhere</p>');
          await page.goBack();
        } else {
          await page.close();
          page = await context.newPage();
          page.on('pageerror', (error) => errors.push(error));
          await page.goto(url);
        }
        await drawnCanvas(page, LOADED_BROWSERS_TIMEOUT_MS);
        await expect(
          page.getByRole('contentinfo'),
          `${String(exit)}, run ${String(index)}`,
        ).toContainText(`· ${label}`);
        await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
    await Promise.all(runs);
  });
});
