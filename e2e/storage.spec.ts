/**
 * End-to-end tests of the F3 scenarios on the production build, plus the storage part
 * of F10 and the `.glb` download: the scene comes back after a page reload (also when
 * the browser refuses `localStorage`), a change made right before a reload or the
 * closing of the tab is kept even when the browser drops the IndexedDB writes of the
 * page being left, a saved `.voxstudio` file opens identically in a blank browser
 * profile, a corrupted file is refused without touching the scene, the editor runs
 * without IndexedDB, and "Exporter" downloads a binary glTF file. Scenes are compared
 * through canvas screenshots.
 */
import { readFile } from 'node:fs/promises';

import { devices, expect, test, type Locator, type Page } from '@playwright/test';

import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/** What the automatic save holds, reduced to what the tests wait for. */
interface AutosavedScene {
  readonly stepCount: number;
  /** Number of voxels, from the length of the 6-byte records. */
  readonly voxelCount: number;
}

/**
 * Reads the scene the application saved in IndexedDB.
 *
 * @param page - Page of the test, with the application loaded (it creates the database).
 * @returns The saved scene, or `null` when nothing was saved yet.
 */
async function autosavedScene(page: Page): Promise<AutosavedScene | null> {
  return page.evaluate(
    () =>
      new Promise<AutosavedScene | null>((resolve, reject) => {
        const opening = indexedDB.open('voxel-studio');
        opening.onerror = () => {
          reject(new Error('Opening the application database failed.'));
        };
        opening.onsuccess = () => {
          const database = opening.result;
          const reading = database
            .transaction('autosave')
            .objectStore('autosave')
            .get('current');
          reading.onerror = () => {
            reject(new Error('Reading the saved scene failed.'));
          };
          reading.onsuccess = () => {
            database.close();
            const record = reading.result as { project: string } | undefined;
            if (record === undefined) {
              resolve(null);
              return;
            }
            const project = JSON.parse(record.project) as {
              stepCount: number;
              voxels: string;
            };
            resolve({
              stepCount: project.stepCount,
              voxelCount: atob(project.voxels).length / 6,
            });
          };
        };
      }),
  );
}

/**
 * Lays one voxel at step 1 and one on top of it at step 2, in the middle of the view.
 *
 * @param page - Page of the test, with the editor open on an empty scene.
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot of the canvas showing the two voxels, pointer away.
 */
async function buildTwoSteps(page: Page, canvas: Locator): Promise<Buffer> {
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);
  const stepOne = await canvas.screenshot();
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, stepOne, false);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  return canvas.screenshot();
}

test('reloading the page restores the scene with its voxels and its steps', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
  await expect.poll(() => autosavedScene(page)).toEqual({ stepCount: 2, voxelCount: 2 });

  const restoredCanvas = await openEditor(page);
  const { away } = await viewportPoints(restoredCanvas);
  await page.mouse.move(away.x, away.y);

  await expectCanvas(restoredCanvas, built, true);
  const strip = page.getByRole('listbox', { name: 'Étapes' });
  await expect(strip.getByRole('option')).toHaveCount(2);
  await expect(strip.getByRole('option', { name: 'Étape 1, 1 voxel' })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
});

/**
 * Opens the editor in a page whose IndexedDB writes the browser will drop, then lays two
 * voxels that IndexedDB never gets.
 *
 * A browser does not finish every IndexedDB write of a page that goes away: Chromium
 * aborts the one whose commit still waits for its quota check, and a change made right
 * before leaving used to be lost that way. Here the transactions of this page are
 * aborted instead of committed from the moment its empty first scene is saved, so that,
 * whatever the timing, the two voxels can only come back through the copy the
 * application makes when the page is left.
 *
 * @param page - Page of the test, not loaded yet. Pages opened later are not affected.
 */
async function layTwoVoxelsIndexedDbNeverGets(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const commit: unknown = Reflect.get(IDBTransaction.prototype, 'commit');
    IDBTransaction.prototype.commit = function dropOrCommit(this: IDBTransaction) {
      if (Reflect.get(window, 'dropsWrites') === true) this.abort();
      else if (typeof commit === 'function') Reflect.apply(commit, this, []);
    };
  });
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  // The empty first scene is saved: a page that restored it would show no voxel.
  await expect.poll(() => autosavedScene(page)).toEqual({ stepCount: 1, voxelCount: 0 });
  await page.evaluate(() => {
    Object.assign(window, { dropsWrites: true });
  });
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
}

/**
 * Checks that a page shows the two voxels laid before the previous one was left, then
 * that it gives them to IndexedDB and removes the copy they came back through.
 *
 * @param page - Page loaded after the one the voxels were laid in.
 */
async function expectTwoVoxelsRestored(page: Page): Promise<void> {
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 2 voxels');
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
  await expect.poll(() => autosavedScene(page)).toEqual({ stepCount: 1, voxelCount: 2 });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('voxel-studio:exit-copy')))
    .toBeNull();
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
}

test('a change made right before a reload is kept when the browser drops its write', async ({
  page,
}) => {
  await layTwoVoxelsIndexedDbNeverGets(page);

  await page.reload();

  await expectTwoVoxelsRestored(page);
});

test('a change made right before the tab is closed is found again in a new tab', async ({
  page,
  context,
}) => {
  await layTwoVoxelsIndexedDbNeverGets(page);

  await page.close();
  const newTab = await context.newPage();
  await openEditor(newTab);

  await expectTwoVoxelsRestored(newTab);
});

test('the scene comes back after a reload when the browser refuses localStorage', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
  const canvas = await openEditor(page);
  const refused = await page.evaluate(() => {
    try {
      return typeof localStorage === 'undefined';
    } catch {
      return true;
    }
  });
  expect(refused, 'localStorage is refused in this page').toBe(true);
  const built = await buildTwoSteps(page, canvas);
  await expect.poll(() => autosavedScene(page)).toEqual({ stepCount: 2, voxelCount: 2 });

  const restoredCanvas = await openEditor(page);
  const { away } = await viewportPoints(restoredCanvas);
  await page.mouse.move(away.x, away.y);

  await expectCanvas(restoredCanvas, built, true);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  // The copy made when the page is left is a safety net: doing without it is silent.
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
  await expect(
    page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: 'sauvegarde automatique' }),
  ).toHaveCount(0);
});

test('a saved .voxstudio file opens identically in a blank browser profile', async ({
  page,
  browser,
  baseURL,
}) => {
  const canvas = await openEditor(page);
  // A color other than the default one, so that the file must carry the color too.
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  const built = await buildTwoSteps(page, canvas);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Scène sans titre.voxstudio');
  await expect(page.getByRole('banner')).toContainText('Enregistré');
  await expect(page.getByRole('banner')).not.toContainText('non enregistrées');
  const filePath = await download.path();

  const blankProfile = await browser.newContext({
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    baseURL,
  });
  try {
    const blankPage = await blankProfile.newPage();
    const blankCanvas = await openEditor(blankPage);
    await expect(blankPage.getByRole('contentinfo')).toContainText(
      'Étape 1 / 1 · 0 voxel',
    );

    const choosing = blankPage.waitForEvent('filechooser');
    await blankPage.getByRole('button', { name: 'Ouvrir' }).click();
    await (await choosing).setFiles(filePath);

    await expect(blankPage.getByRole('contentinfo')).toContainText(
      'Étape 2 / 2 · 2 voxels',
    );
    const { away } = await viewportPoints(blankCanvas);
    await blankPage.mouse.move(away.x, away.y);
    await expectCanvas(blankCanvas, built, true);
    await expect(
      blankPage.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
    ).toHaveCount(2);
    await expect(blankPage.getByRole('banner')).toContainText('Enregistré');
  } finally {
    await blankProfile.close();
  }
});

test('a corrupted file is refused with a message and the scene stays intact', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'maison.voxstudio',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":1,"size":{"x":32,"y":32'),
  });

  // The messages are hidden for the screenshots (see openEditor), still in the page.
  const message = page
    .getByRole('alert', { includeHidden: true })
    .filter({ hasText: 'Ouverture impossible : « maison.voxstudio »' });
  await expect(message).toHaveCount(1);
  await expect(message).toContainText("La scène en cours n'a pas été modifiée.");
  await expectCanvas(canvas, built, true);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  // The scene has unsaved changes, yet a refused file never asks whether to replace it.
  expect(asked).toBe(false);

  // Undo still works on the scene that was kept.
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 1 voxel');
});

test('a file of another format is refused the same way', async ({ page }) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'modele.vox',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([0x56, 0x4f, 0x58, 0x20, 0x96, 0x00, 0x00, 0x00]),
  });

  await expect(
    page
      .getByRole('alert', { includeHidden: true })
      .filter({ hasText: 'Ouverture impossible : « modele.vox »' }),
  ).toHaveCount(1);
  await expectCanvas(canvas, built, true);
  expect(asked).toBe(false);
});

test('"Nouveau" warns before replacing a scene that is not saved in a file', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  await buildTwoSteps(page, canvas);

  await page.getByRole('button', { name: 'Nouveau' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expect(dialog.getByRole('alert')).toContainText(
    "La scène actuelle n'est pas enregistrée dans un fichier.",
  );

  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: "Enregistrer d'abord" }).click();
  await downloading;
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await dialog.getByLabel('Nom').fill('Phare');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(page.getByRole('banner')).toContainText('Phare');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
});

test('the editor works without IndexedDB and says the automatic save is off', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);

  await expect(
    page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: 'La sauvegarde automatique est désactivée' }),
  ).toHaveCount(1);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');

  // Nothing was kept: a reload starts from the empty scene, with the same warning.
  await openEditor(page);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
});

test('"Exporter" downloads a binary glTF file', async ({ page }) => {
  const canvas = await openEditor(page);
  await buildTwoSteps(page, canvas);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toMatch(/\.glb$/);
  const content = await readFile(await download.path());
  // Header of a binary glTF file: the magic "glTF", then the container version 2.
  expect(content.subarray(0, 4).toString('latin1')).toBe('glTF');
  expect(content.readUInt32LE(4)).toBe(2);
  expect(content.readUInt32LE(8)).toBe(content.length);
});
