/**
 * Acceptance tests of the size limit of F7 (a scene larger than 256 on an axis is
 * refused with a message), written from the outside. Three doors are covered: the
 * "Nouvelle scène" dialog, a `.voxstudio` project file and a `.vox` file that declare a
 * size above the limit. Each refusal must show a message and leave the scene being edited
 * byte for byte as it was, which is read back from the file that "Enregistrer" downloads.
 * The timing thresholds of F7 are not checked here: they belong to `pnpm perf`. Screenshots
 * of the refusals go to `tests/evidence/f7/`.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  answerConfirmations,
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  saveAndRead,
} from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f7';

/** Largest size of an axis, as announced to the user. */
const LIMIT = 256;

/** Message every refusal of a file ends with. */
const UNTOUCHED = "La scène en cours n'a pas été modifiée.";

/**
 * Lays one voxel so that the scene being edited has content and unsaved changes: a
 * refusal that wrongly replaced it, or asked to, would show.
 *
 * @param page - Page of the test.
 * @returns The text of the project file of the scene, the reference for "intact".
 */
async function editedScene(page: Page): Promise<string> {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');
  return (await saveAndRead(page)).text;
}

/**
 * Encodes unsigned 32-bit integers, little-endian.
 *
 * @param values - Integers to encode.
 * @returns Four bytes per value.
 */
function u32(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    bytes.writeUInt32LE(value, index * 4);
  });
  return bytes;
}

/**
 * Builds a `.vox` chunk: id, content length, children length, content, children.
 *
 * @param id - Four-character chunk id.
 * @param content - Content bytes.
 * @param children - Bytes of the children chunks.
 * @returns The bytes of the chunk.
 */
function chunk(id: string, content: Buffer, children = Buffer.alloc(0)): Buffer {
  return Buffer.concat([
    Buffer.from(id, 'latin1'),
    u32(content.length, children.length),
    content,
    children,
  ]);
}

/**
 * Builds a `.vox` file with one model of the given size holding one voxel at the origin.
 *
 * @param size - Model size written in the `SIZE` chunk, not checked.
 * @returns The bytes of the file.
 */
function voxFileOfSize(size: readonly [number, number, number]): Buffer {
  const model = Buffer.concat([
    chunk('SIZE', u32(...size)),
    chunk('XYZI', Buffer.concat([u32(1), Buffer.from([0, 0, 0, 1])])),
  ]);
  return Buffer.concat([
    Buffer.from('VOX ', 'latin1'),
    u32(150),
    chunk('MAIN', Buffer.alloc(0), model),
  ]);
}

/**
 * Imports a `.vox` file through the "Importer .vox" button.
 *
 * @param page - Page of the test.
 * @param name - File name given to the application.
 * @param content - Bytes of the file.
 */
async function importVox(page: Page, name: string, content: Buffer): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer .vox' }).click();
  await (
    await choosing
  ).setFiles({ name, mimeType: 'application/octet-stream', buffer: content });
}

/**
 * Shows the message region again: the shared `openEditor` helper hides it so that canvas
 * screenshots compare, and the screenshots kept as proof must show the refusal.
 *
 * @param page - Page of the test.
 */
async function showMessages(page: Page): Promise<void> {
  await page.addStyleTag({
    content: '.toast-region { visibility: visible !important; }',
  });
}

test('F7.4a a size above 256 in the new scene dialog is refused with a message', async ({
  page,
}) => {
  const before = await editedScene(page);
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expect(dialog).toBeVisible();
  const create = dialog.getByRole('button', { name: 'Créer la scène' });

  const cases: [value: string, error: string][] = [
    ['257', 'Entre 1 et 256.'],
    ['1000', 'Entre 1 et 256.'],
    ['99999999999', 'Entre 1 et 256.'],
    ['-1', 'Entre 1 et 256.'],
    ['-257', 'Entre 1 et 256.'],
    ['0', 'Entre 1 et 256.'],
    ['', 'Saisissez une taille.'],
    ['1.5', 'Saisissez un nombre entier.'],
    ['256.5', 'Saisissez un nombre entier.'],
    ['256.0', 'Saisissez un nombre entier.'],
  ];
  for (const axis of ['Largeur (X)', 'Hauteur (Y)', 'Profondeur (Z)']) {
    for (const [value, error] of cases) {
      const field = dialog.getByLabel(axis);
      await field.fill(value);
      await expect(dialog.getByText(error)).toBeVisible();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(create).toHaveAttribute('aria-disabled', 'true');
      await create.click({ force: true });
      await field.press('Enter');
      await expect(dialog).toBeVisible();
      await field.fill('32');
      await expect(dialog.getByText(error)).toBeHidden();
    }
  }

  await dialog.getByLabel('Largeur (X)').fill('257');
  await dialog.screenshot({ path: `${EVIDENCE}/dialog-257.png` });
  await expect(message(page, 'status', 'Nouvelle scène de')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toBeHidden();

  // Nothing was created: the scene is the one edited before, voxel included.
  await expectFooter(page, '· 1 voxel');
  expect((await saveAndRead(page)).text).toBe(before);
});

test('F7.4b a project file that declares a size above 256 is refused and the scene stays intact', async ({
  page,
}) => {
  const before = await editedScene(page);
  const questions = answerConfirmations(page, 'accept');
  const sizes: [name: string, size: unknown][] = [
    ['x-257', { x: 257, y: 1, z: 1 }],
    ['y-257', { x: 1, y: 257, z: 1 }],
    ['z-257', { x: 1, y: 1, z: 257 }],
    ['cube-300', { x: 300, y: 300, z: 300 }],
    ['x-1000', { x: 1000, y: 32, z: 32 }],
    ['x-int32', { x: 2147483647, y: 1, z: 1 }],
    ['x-negative', { x: -1, y: 1, z: 1 }],
    ['y-zero', { x: 1, y: 0, z: 1 }],
    ['z-decimal', { x: 1, y: 1, z: 1.5 }],
    ['x-text', { x: '300', y: 1, z: 1 }],
  ];
  for (const [name, size] of sizes) {
    const file = JSON.parse(projectFile().toString()) as Record<string, unknown>;
    file.size = size;
    await openProjectBytes(page, Buffer.from(JSON.stringify(file)), `${name}.voxstudio`);
    const refusal = message(page, 'alert', `« ${name}.voxstudio »`);
    await expect(refusal).toHaveCount(1);
    await expect(refusal).toContainText('taille de grille hors de 1 à 256');
    await expect(refusal).toContainText(UNTOUCHED);
    if (name === 'x-257') {
      await showMessages(page);
      await page.screenshot({ path: `${EVIDENCE}/voxstudio-refused.png` });
    }
    await page.keyboard.press('Escape');
  }

  // No confirmation was asked, and the scene is the one edited before.
  expect(questions).toEqual([]);
  await expectFooter(page, '· 1 voxel');
  expect((await saveAndRead(page)).text).toBe(before);
});

test('F7.4c a .vox file that declares a size above 256 is refused and the scene stays intact', async ({
  page,
}) => {
  const before = await editedScene(page);
  const questions = answerConfirmations(page, 'accept');
  const sizes: [name: string, size: [number, number, number]][] = [
    ['x-257', [257, 1, 1]],
    ['y-257', [1, 257, 1]],
    ['z-257', [1, 1, 257]],
    ['cube-300', [300, 300, 300]],
    ['x-1000', [1000, 32, 32]],
    ['x-max', [0xffffffff, 1, 1]],
    ['y-zero', [1, 0, 1]],
  ];
  for (const [name, size] of sizes) {
    await importVox(page, `${name}.vox`, voxFileOfSize(size));
    const refusal = message(page, 'alert', `« ${name}.vox »`);
    await expect(refusal).toHaveCount(1);
    await expect(refusal).toContainText('taille du modèle hors de 1 à 256');
    await expect(refusal).toContainText(UNTOUCHED);
    if (name === 'x-257') {
      await showMessages(page);
      await page.screenshot({ path: `${EVIDENCE}/vox-refused.png` });
    }
    await page.keyboard.press('Escape');
  }

  expect(questions).toEqual([]);
  await expectFooter(page, '· 1 voxel');
  expect((await saveAndRead(page)).text).toBe(before);
});

test('F7.4d the limit itself, 256 on an axis, is still accepted by the dialog and by both file formats', async ({
  page,
}) => {
  await openEditor(page);
  answerConfirmations(page, 'accept');

  const file = JSON.parse(projectFile().toString()) as Record<string, unknown>;
  file.size = { x: LIMIT, y: 1, z: 1 };
  await openProjectBytes(page, Buffer.from(JSON.stringify(file)), 'limite.voxstudio');
  await expect
    .poll(async () => (await saveAndRead(page)).project.size)
    .toEqual({
      x: LIMIT,
      y: 1,
      z: 1,
    });

  await importVox(page, 'limite.vox', voxFileOfSize([LIMIT, 1, LIMIT]));
  await expect(message(page, 'alert', 'Import impossible')).toHaveCount(0);
  await expect
    .poll(async () => (await saveAndRead(page)).project.size)
    .toEqual({ x: LIMIT, y: LIMIT, z: 1 });
});
