/**
 * End-to-end test of a complete working session on the production build, watched for
 * refusals of the Content Security Policy: a `.vox` import, the editing tools, undo and
 * redo, the replay of the steps, the preview with PNG captures at two sizes, the `.vox`
 * and `.glb` exports, the shortcut help and a reload. Every downloaded file must be
 * non-empty and well formed, and no download address may be revoked while the browser
 * could still be saving the file.
 *
 * It complements `content-security-policy.spec.ts`, whose session takes another route
 * (project file, new scene dialog), and runs on the main build only.
 */
import { readFile } from 'node:fs/promises';

import { expect, test, type Download, type Page } from '@playwright/test';

import { expectFooter } from './acceptance-support';
import { watchPolicyViolations } from './content-security-policy-support';
import {
  clickAndLeave,
  countDistinctColors,
  openEditor,
  viewportPoints,
} from './support';

/** First eight bytes of every PNG file. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The three voxels of the imported model: a short row on the ground. */
const MODEL_VOXELS = [
  [0, 0, 0],
  [1, 0, 0],
  [2, 0, 0],
] as const;

/** Index of the color given to each voxel of the imported model. */
const MODEL_COLOR = 5;

/**
 * Builds a chunk of a `.vox` file, with its children.
 *
 * @param id - Four-character chunk id.
 * @param content - Bytes of the content.
 * @param children - Bytes of the child chunks.
 * @returns The chunk.
 */
function voxChunk(id: string, content: Buffer, children = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(12);
  header.write(id, 0, 'latin1');
  header.writeUInt32LE(content.length, 4);
  header.writeUInt32LE(children.length, 8);
  return Buffer.concat([header, content, children]);
}

/**
 * Builds the `.vox` file of the imported model, byte by byte from the format.
 *
 * @returns The bytes of the file.
 */
function modelFile(): Buffer {
  const size = Buffer.alloc(12);
  size.writeUInt32LE(8, 0);
  size.writeUInt32LE(8, 4);
  size.writeUInt32LE(8, 8);
  const records = Buffer.alloc(4 + MODEL_VOXELS.length * 4);
  records.writeUInt32LE(MODEL_VOXELS.length, 0);
  MODEL_VOXELS.forEach(([x, y, z], index) => {
    records.set([x, y, z, MODEL_COLOR], 4 + index * 4);
  });
  const children = Buffer.concat([voxChunk('SIZE', size), voxChunk('XYZI', records)]);
  const header = Buffer.alloc(8);
  header.write('VOX ', 0, 'latin1');
  header.writeUInt32LE(150, 4);
  return Buffer.concat([header, voxChunk('MAIN', Buffer.alloc(0), children)]);
}

/**
 * Reads the pixel width written in the header of a PNG file.
 *
 * @param bytes - Content of the file.
 * @returns The width in pixels.
 */
function pngWidth(bytes: Buffer): number {
  return bytes.readUInt32BE(16);
}

/**
 * Reads a download from disk and checks it is not empty.
 *
 * @param download - Download that finished.
 * @returns The bytes of the file.
 */
async function readDownload(download: Download): Promise<Buffer> {
  const bytes = await readFile(await download.path());
  expect(bytes.length).toBeGreaterThan(0);
  return bytes;
}

/**
 * Starts a download from the interface and reads the file.
 *
 * @param page - Page of the test.
 * @param start - Action that triggers the download.
 * @returns The bytes of the file.
 */
async function downloadOf(page: Page, start: () => Promise<void>): Promise<Buffer> {
  const downloading = page.waitForEvent('download');
  await start();
  return readDownload(await downloading);
}

test('a whole working session runs without any policy refusal and every download is complete', async ({
  page,
}) => {
  const violations = await watchPolicyViolations(page);
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (line) => {
    if (line.type() === 'error' && !line.text().startsWith('securitypolicyviolation ')) {
      problems.push(line.text());
    }
  });
  // Records when the page revokes a download address, on the clock of the page.
  await page.addInitScript(() => {
    const revoked: number[] = [];
    Object.assign(window, { revokedAt: revoked });
    const original = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (address: string): void => {
      revoked.push(performance.now());
      original(address);
    };
  });

  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const footer = page.getByRole('contentinfo');

  // Import of a `.vox` model.
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer .vox' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'row.vox',
    mimeType: 'application/octet-stream',
    buffer: modelFile(),
  });
  await expectFooter(page, 'Étape 1 / 1 · 3 voxels');

  // A second step, a voxel, then a box and a fill.
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expect(footer).toContainText('Étape 2 / 2');
  const beforeBox = await footer.innerText();
  await page.keyboard.press('b');
  await page.mouse.move(center.x - 70, center.y + 30);
  await page.mouse.down();
  await page.mouse.move(center.x + 70, center.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(away.x, away.y);
  await expect(footer).not.toHaveText(beforeBox);
  await page.keyboard.press('r');
  await clickAndLeave(page, center, away);

  // Undo and redo.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+Shift+z');
  await expect(footer).toContainText('Étape 2 / 2');

  // Replay of the steps.
  await page.getByRole('button', { name: 'Aller au début' }).click();
  await expect(footer).toContainText('Étape 1 / 2');
  await page.getByRole('button', { name: 'Lire' }).click();
  // The replay ends on the last step, where jumping to the end is no longer possible.
  await expect(page.getByRole('button', { name: 'Aller à la fin' })).toBeDisabled();
  await expect(footer).toContainText('Étape 2 / 2');

  // Preview, and two PNG captures of different sizes.
  const preview = page.getByRole('switch', { name: 'Aperçu maquette' });
  await preview.click();
  await expect(preview).toHaveAttribute('aria-checked', 'true');
  const single = await downloadOf(page, () =>
    page.getByRole('button', { name: 'Capture PNG' }).click(),
  );
  const double = await downloadOf(page, async () => {
    await page.getByRole('button', { name: 'Taille de la capture' }).click();
    await page.getByRole('menuitem', { name: '×2 · double taille' }).click();
  });
  for (const png of [single, double]) {
    expect(png.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);
  }
  expect(pngWidth(double)).toBe(2 * pngWidth(single));
  await preview.click();
  await expect(preview).toHaveAttribute('aria-checked', 'false');

  // Exports.
  const vox = await downloadOf(page, async () => {
    await page.getByRole('button', { name: 'Exporter' }).click();
    await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
  });
  expect(vox.subarray(0, 4).toString('latin1')).toBe('VOX ');
  const glb = await downloadOf(page, async () => {
    await page.getByRole('button', { name: 'Exporter' }).click();
    await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  });
  expect(glb.subarray(0, 4).toString('latin1')).toBe('glTF');
  expect(glb.readUInt32LE(8)).toBe(glb.length);

  // Shortcut help.
  await page.getByRole('button', { name: 'Raccourcis' }).click();
  const help = page.getByRole('dialog', { name: 'Raccourcis' });
  await expect(help).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();

  // The four downloads of the session were not revoked yet: a browser that saves the
  // file after the click still needs the address.
  const revoked = await page.evaluate(
    () => (window as unknown as { revokedAt: number[] }).revokedAt,
  );
  const clock = await page.evaluate(() => performance.now());
  expect(revoked.filter((time) => clock - time < 20_000)).toEqual([]);

  // Reload: the scene comes back as it was left.
  const summary = footer.getByText(/^Étape \d+ \/ \d+ · /);
  const beforeReload = await summary.innerText();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
  await page.reload();
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await expect(summary).toHaveText(beforeReload);

  expect(problems).toEqual([]);
  expect(violations).toEqual({ events: [], consoleLines: [] });
});
