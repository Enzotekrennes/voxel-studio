/**
 * End-to-end tests of the F4 scenarios on the production build: importing a `.vox` file
 * shows its voxels at step 1, a scene exported to `.vox` and imported again gives the
 * same image, the export says that build steps are not kept, and an invalid file is
 * refused with a message while the scene stays intact. Also covers the confirmation asked before an import replaces a scene that is
 * not saved in a file. Scenes are compared through canvas screenshots.
 */
import { readFile } from 'node:fs/promises';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { answerConfirmations } from './acceptance-support';
import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/**
 * A `.vox` file written byte by byte from the format specification: one model of size
 * 3 × 3 × 3 holding three voxels of the default palette (the file has no `RGBA` chunk).
 */
const THREE_VOXEL_MODEL = Buffer.from([
  // "VOX ", version 150
  0x56, 0x4f, 0x58, 0x20, 0x96, 0x00, 0x00, 0x00,
  // "MAIN": no content, 52 bytes of children (24 + 28)
  0x4d, 0x41, 0x49, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x34, 0x00, 0x00, 0x00,
  // "SIZE": 12 bytes of content, no children; size 3 x 3 x 3
  0x53, 0x49, 0x5a, 0x45, 0x0c, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x00,
  0x00, 0x00, 0x03, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0x00,
  // "XYZI": 16 bytes of content, no children; 3 voxels as x, y, z, color index
  0x58, 0x59, 0x5a, 0x49, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0xd8, 0x01, 0x01, 0x00, 0xe2, 0x01, 0x01, 0x01, 0xec,
]);

/**
 * Chooses a file with the "Importer .vox" button of the top bar.
 *
 * @param page - Page of the test, with the editor open.
 * @param name - Name of the file given to the application.
 * @param content - Bytes of the file.
 */
async function importVoxFile(page: Page, name: string, content: Buffer): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer .vox' }).click();
  await (
    await choosing
  ).setFiles({ name, mimeType: 'application/octet-stream', buffer: content });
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

test('importing a .vox file shows its voxels, all at step 1', async ({ page }) => {
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await importVoxFile(page, 'Petit phare.vox', THREE_VOXEL_MODEL);

  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 3 voxels');
  await expect(page.getByRole('banner')).toContainText('Petit phare');
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
  await expectCanvas(canvas, empty, false);
  // The messages are hidden for the screenshots (see openEditor), still in the page.
  await expect(
    page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: '« Petit phare.vox » importé · 3 voxels.' }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(1);
});

/**
 * Lays two voxels at step 1, one on the face of the other, in the middle of the view.
 *
 * @param page - Page of the test, with the editor open on an empty scene.
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot of the canvas showing the two voxels, pointer away.
 */
async function buildOneStep(page: Page, canvas: Locator): Promise<Buffer> {
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);
  const first = await canvas.screenshot();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, first, false);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 2 voxels');
  return canvas.screenshot();
}

test('a scene exported to .vox and imported again gives the same image', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  // A color other than the default one, so that the file must carry the color too.
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  // A single step: the view shades the border between two steps, which a .vox file
  // cannot keep, so the image is compared on a scene the format describes entirely.
  const built = await buildOneStep(page, canvas);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe('Scène sans titre.vox');
  const content = await readFile(await download.path());
  // Header of a .vox file: the magic "VOX ", then the format version 150.
  expect(content.subarray(0, 4).toString('latin1')).toBe('VOX ');
  expect(content.readUInt32LE(4)).toBe(150);

  // The scene is not saved in a file: the import asks before replacing it.
  let question = '';
  page.once('dialog', (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await importVoxFile(page, 'Copie.vox', content);

  // The name proves that the scene shown is the imported one.
  await expect(page.getByRole('banner')).toContainText('Copie');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 2 voxels');
  expect(question).toContain("La scène actuelle n'est pas enregistrée dans un fichier.");
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, built, true);
});

test('exporting a scene with several steps says that they are not kept', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  await buildTwoSteps(page, canvas);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
  const content = await readFile(await (await downloading).path());

  await expect(
    page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: 'Les étapes ne sont pas conservées dans un fichier .vox.' }),
  ).toHaveCount(1);

  page.once('dialog', (dialog) => {
    void dialog.accept();
  });
  await importVoxFile(page, 'Copie.vox', content);

  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1 · 2 voxels');
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(1);
});

test('a truncated .vox file is refused with a message and the scene stays intact', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  await importVoxFile(page, 'coupé.vox', THREE_VOXEL_MODEL.subarray(0, 50));

  const message = page
    .getByRole('alert', { includeHidden: true })
    .filter({ hasText: 'Import impossible : « coupé.vox »' });
  await expect(message).toHaveCount(1);
  await expect(message).toContainText("La scène en cours n'a pas été modifiée.");
  await expectCanvas(canvas, built, true);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  expect(asked).toBe(false);

  // Undo still works on the scene that was kept.
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 1 voxel');
});

test('a file without the .vox header is refused the same way', async ({ page }) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });

  await importVoxFile(page, 'maison.vox', Buffer.from('{"version":1,"size":{"x":32}}'));

  await expect(
    page
      .getByRole('alert', { includeHidden: true })
      .filter({ hasText: 'Import impossible : « maison.vox »' }),
  ).toHaveCount(1);
  await expectCanvas(canvas, built, true);
  expect(asked).toBe(false);
});

test('declining the confirmation keeps the scene that is not saved in a file', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const built = await buildTwoSteps(page, canvas);
  const banner = page.getByRole('banner');
  await expect(banner).toContainText('Modifications non enregistrées');
  const questions = answerConfirmations(page, 'dismiss');

  await importVoxFile(page, 'Petit phare.vox', THREE_VOXEL_MODEL);

  // The question was asked, about this file, and answered no: only then does an
  // unchanged scene prove that the answer was obeyed.
  await expect
    .poll(() => questions)
    .toEqual([
      "La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « Petit phare.vox » ?",
    ]);
  await expect(page.getByRole('button', { name: 'Importer .vox' })).toBeEnabled();
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  await expect(banner).toContainText('Scène sans titre');
  await expect(banner).toContainText('Modifications non enregistrées');
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, built, true);
  // Declining is not an error and nothing was imported: no message says otherwise.
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
  await expect(
    page.getByRole('status', { includeHidden: true }).filter({ hasText: 'importé' }),
  ).toHaveCount(0);
  expect(questions).toHaveLength(1);

  // Undo still works on the scene that was kept.
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 1 voxel');
});
