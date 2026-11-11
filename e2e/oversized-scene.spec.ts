/**
 * End-to-end tests of the protection against scenes too heavy to be displayed, on the
 * production build: a valid `.vox` or `.voxstudio` file whose scene shows more faces
 * than the editor accepts is refused with a message and leaves the scene and its
 * automatic save intact, such a scene found in the browser storage at start is neither
 * opened nor erased, and `?reset` in the address starts on an empty scene.
 *
 * The heavy scene is a 96³ checkerboard: 442 368 voxels, none touching another by a
 * face, hence 2 654 208 faces, above the limit of 2 400 000.
 */
import { expect, test, type Page } from '@playwright/test';

import { message, openFile, projectFile, type FileVoxel } from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints } from './support';

/** Edge of the heavy checkerboard, in voxels. */
const HEAVY_SIZE = 96;

/** Number of voxels of the heavy checkerboard: one cell out of two. */
const HEAVY_VOXEL_COUNT = HEAVY_SIZE ** 3 / 2;

/**
 * Lists the cells of the heavy checkerboard.
 *
 * @returns One voxel out of two on each axis, of color 1 at step 1.
 */
function checkerboardVoxels(): FileVoxel[] {
  const voxels: FileVoxel[] = [];
  for (let z = 0; z < HEAVY_SIZE; z += 1) {
    for (let y = 0; y < HEAVY_SIZE; y += 1) {
      for (let x = (y + z) % 2; x < HEAVY_SIZE; x += 2) {
        voxels.push({ x, y, z, color: 1, step: 1 });
      }
    }
  }
  return voxels;
}

/**
 * Builds a chunk of a `.vox` file, without children.
 *
 * @param id - Four-character chunk id.
 * @param content - Bytes of the content.
 * @returns The chunk: id, content length, children length (zero), content.
 */
function voxChunk(id: string, content: Buffer): Buffer {
  const header = Buffer.alloc(12);
  header.write(id, 0, 'latin1');
  header.writeUInt32LE(content.length, 4);
  return Buffer.concat([header, content]);
}

/**
 * Builds a valid `.vox` file holding the heavy checkerboard, byte by byte from the
 * format specification.
 *
 * @returns The bytes of the file, about 1.8 MB.
 */
function heavyVoxFile(): Buffer {
  const size = Buffer.alloc(12);
  size.writeUInt32LE(HEAVY_SIZE, 0);
  size.writeUInt32LE(HEAVY_SIZE, 4);
  size.writeUInt32LE(HEAVY_SIZE, 8);
  const voxels = checkerboardVoxels();
  const records = Buffer.alloc(4 + voxels.length * 4);
  records.writeUInt32LE(voxels.length, 0);
  voxels.forEach((voxel, index) => {
    records.set([voxel.x, voxel.y, voxel.z, voxel.color], 4 + index * 4);
  });
  const children = Buffer.concat([voxChunk('SIZE', size), voxChunk('XYZI', records)]);
  const main = Buffer.alloc(12);
  main.write('MAIN', 0, 'latin1');
  main.writeUInt32LE(children.length, 8);
  const header = Buffer.alloc(8);
  header.write('VOX ', 0, 'latin1');
  header.writeUInt32LE(150, 4);
  return Buffer.concat([header, main, children]);
}

/**
 * Builds a valid `.voxstudio` file holding the heavy checkerboard.
 *
 * @returns The bytes of the file, about 3.5 MB.
 */
function heavyProjectFile(): Buffer {
  return projectFile({
    name: 'Damier',
    size: { x: HEAVY_SIZE, y: HEAVY_SIZE, z: HEAVY_SIZE },
    stepCount: 1,
    voxels: checkerboardVoxels(),
  });
}

/**
 * Counts the voxels of the scene the application saved in IndexedDB.
 *
 * @param page - Page of the test, with the application loaded (it creates the database).
 * @returns The number of voxels, from the length of the 6-byte records, or `null` when
 *   nothing was saved yet.
 */
async function autosavedVoxelCount(page: Page): Promise<number | null> {
  return page.evaluate(
    () =>
      new Promise<number | null>((resolve, reject) => {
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
            const project = JSON.parse(record.project) as { voxels: string };
            resolve(atob(project.voxels).length / 6);
          };
        };
      }),
  );
}

/**
 * Replaces the scene the application saved in IndexedDB, as a previous visit would have.
 *
 * @param page - Page of the test, with the application loaded (it creates the database).
 * @param project - Text of the project file to store as the saved scene.
 */
async function plantAutosave(page: Page, project: string): Promise<void> {
  await page.evaluate(
    (text) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('voxel-studio');
        opening.onerror = () => {
          reject(new Error('Opening the application database failed.'));
        };
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction('autosave', 'readwrite');
          transaction
            .objectStore('autosave')
            .put({ project: text, unsavedChanges: true, savedAt: Date.now() }, 'current');
          transaction.onerror = () => {
            reject(new Error('Writing the saved scene failed.'));
          };
          transaction.oncomplete = () => {
            database.close();
            resolve();
          };
        };
      }),
    project,
  );
}

/**
 * Opens the editor and lays one voxel in the middle of the view.
 *
 * @param page - Page of the test.
 * @remarks Returns once the scene of one voxel is saved in IndexedDB.
 */
async function openEditorWithOneVoxel(page: Page): Promise<void> {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
  await expect.poll(() => autosavedVoxelCount(page)).toBe(1);
}

/**
 * Checks that a refused file left everything as it was: the scene of one voxel, its
 * undo history and its automatic save.
 *
 * @param page - Page of the test, after the refusal message was shown.
 */
async function expectOneVoxelSceneIntact(page: Page): Promise<void> {
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
  expect(await autosavedVoxelCount(page)).toBe(1);
  // The page still answers, and undo still works on the scene that was kept.
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
}

test('a .vox model too heavy to be displayed is refused and the scene stays intact', async ({
  page,
}) => {
  await openEditorWithOneVoxel(page);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer .vox' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'damier.vox',
    mimeType: 'application/octet-stream',
    buffer: heavyVoxFile(),
  });

  const refusal = message(
    page,
    'alert',
    'Import impossible : le modèle de « damier.vox »',
  );
  await expect(refusal).toHaveCount(1);
  await expect(refusal).toContainText('trop lourd à afficher');
  await expect(refusal).toContainText("La scène en cours n'a pas été modifiée.");
  // A refused file never asks whether it may replace the scene.
  expect(asked).toBe(false);
  await expectOneVoxelSceneIntact(page);
});

test('a .voxstudio scene too heavy to be displayed is refused the same way', async ({
  page,
}) => {
  await openEditorWithOneVoxel(page);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  await openFile(page, {
    name: 'damier.voxstudio',
    mimeType: 'application/json',
    buffer: heavyProjectFile(),
  });

  const refusal = message(
    page,
    'alert',
    'Ouverture impossible : la scène de « damier.voxstudio »',
  );
  await expect(refusal).toHaveCount(1);
  await expect(refusal).toContainText('trop lourde à afficher');
  await expect(refusal).toContainText("La scène en cours n'a pas été modifiée.");
  expect(asked).toBe(false);
  await expectOneVoxelSceneIntact(page);
});

test('a heavy scene saved in the browser is neither opened at start nor erased', async ({
  page,
}) => {
  await openEditorWithOneVoxel(page);
  await plantAutosave(page, heavyProjectFile().toString('utf8'));

  const canvas = await openEditor(page);

  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
  await expect(
    message(page, 'status', 'La dernière scène sauvegardée dans le navigateur'),
  ).toContainText('trop lourde à afficher');
  // Whatever the automatic save had left to write is written now: the empty scene
  // opened instead must not have replaced the heavy one.
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(await autosavedVoxelCount(page)).toBe(HEAVY_VOXEL_COUNT);

  // Once the user changes the scene, it is saved as usual.
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
  await expect.poll(() => autosavedVoxelCount(page)).toBe(1);
});

test('"?reset" in the address starts on an empty scene, once', async ({ page }) => {
  await openEditorWithOneVoxel(page);

  await page.goto('/?reset');

  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 0 voxel');
  // The parameter is gone: reloading the page does not reset again.
  await expect(page).not.toHaveURL(/reset/);
  // The empty scene replaces the saved one, like any new scene.
  await expect.poll(() => autosavedVoxelCount(page)).toBe(0);
  // Asked for by the user: nothing to report.
  await expect(message(page, 'status', 'sauvegardée dans le navigateur')).toHaveCount(0);
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);

  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
  await expect.poll(() => autosavedVoxelCount(page)).toBe(1);
  await page.reload();
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 1 voxel');
});
