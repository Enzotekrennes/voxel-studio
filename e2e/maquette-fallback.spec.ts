/**
 * End-to-end regression tests of the maquette preview that fails while it draws its
 * first image, on the production build, through the editor interface: the graphics
 * driver throws when the preview allocates its multisampled image. The preview is then
 * announced as unavailable, and the failed start must leave no trace in the renderer:
 * the editing view is, pixel for pixel, the one shown before, and the captured PNG is,
 * byte for byte, the one of a viewport whose preview was refused before anything of it
 * was created.
 * The other ways for the preview to be unavailable, and what the interface says about
 * them, are tested in `maquette.spec.ts`.
 */
import { readFile } from 'node:fs/promises';

import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/**
 * Time allowed to each test, in milliseconds: it opens the editor twice, and the default
 * configuration runs Chromium with a software renderer.
 */
const FALLBACK_TEST_TIMEOUT_MS = 120_000;

/** What the interface says when the preview failed to start, in French. */
const START_FAILED_MESSAGE =
  "Aperçu maquette indisponible : l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur. Le mode édition reste utilisable.";

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Makes the graphics driver throw when a multisampled image is allocated: the model
 * image of the maquette preview is the only one the application asks for, during the
 * first draw of the preview. Serialized into the page before the application starts: it
 * cannot use anything defined outside its own body.
 */
function failMultisampledImages(): void {
  Reflect.set(
    WebGL2RenderingContext.prototype,
    'renderbufferStorageMultisample',
    function (): never {
      throw new Error('Simulated driver failure: no multisampled image.');
    },
  );
}

/**
 * Makes the browser report no way to draw into high-precision images: the maquette
 * preview is then refused by its capability probe, before any of its passes is created
 * and without a single call to the renderer. Serialized into the page before the
 * application starts: it cannot use anything defined outside its own body.
 */
function removeFloatColorBuffers(): void {
  const original: unknown = Reflect.get(WebGL2RenderingContext.prototype, 'getExtension');
  if (typeof original !== 'function') return;
  Reflect.set(
    WebGL2RenderingContext.prototype,
    'getExtension',
    function (this: unknown, name: unknown): unknown {
      if (name === 'EXT_color_buffer_float' || name === 'EXT_color_buffer_half_float') {
        return null;
      }
      const extension: unknown = Reflect.apply(original, this, [name]);
      return extension;
    },
  );
}

/**
 * The switch of the top bar that shows the maquette preview.
 *
 * @param page - Page of the test.
 * @returns The switch.
 */
function previewSwitch(page: Page): Locator {
  return page.getByRole('switch', { name: 'Aperçu maquette' });
}

/**
 * Finds a message of the interface by its text, whether or not it is visible (the
 * shared `openEditor` helper hides the message region for canvas screenshots).
 *
 * @param page - Page of the test.
 * @param text - Text the message must contain.
 * @returns The matching messages.
 */
function message(page: Page, text: string): Locator {
  return page.getByRole('status', { includeHidden: true }).filter({ hasText: text });
}

/**
 * Waits until the canvas stops changing, then captures it.
 *
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot equal to the one taken just before it.
 */
async function settledScreenshot(canvas: Locator): Promise<Buffer> {
  let previous = await canvas.screenshot();
  await expect
    .poll(async () => {
      const current = await canvas.screenshot();
      const settled = current.equals(previous);
      previous = current;
      return settled;
    })
    .toBe(true);
  return previous;
}

/**
 * Opens the editor and lays two voxels, one on the other, in the middle of the table.
 *
 * @param page - Page of the test.
 * @returns The canvas of the viewport, focused, pointer away from the scene, and a
 *   screenshot of it once it shows the two voxels in the editing view.
 */
async function openSceneOfTwoVoxels(
  page: Page,
): Promise<{ readonly canvas: Locator; readonly edit: Buffer }> {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('· 2 voxels');
  await canvas.focus();
  return { canvas, edit: await settledScreenshot(canvas) };
}

/**
 * Runs "Capture PNG" from the keyboard, so that the pointer stays where it is, and reads
 * the downloaded file.
 *
 * @param page - Page of the test.
 * @param canvas - The canvas of the viewport; it gets the focus back afterwards.
 * @returns The content of the file, checked to be a PNG.
 */
async function capture(page: Page, canvas: Locator): Promise<Buffer> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Capture PNG' }).focus();
  await page.keyboard.press('Enter');
  const bytes = await readFile(await (await downloading).path());
  await canvas.focus();
  expect(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
  return bytes;
}

/**
 * Captures the same scene of two voxels in a browser session of its own, where the
 * preview is refused by its capability probe: the image is the editing view drawn by a
 * renderer the preview never touched.
 *
 * @param browser - Browser of the test.
 * @returns The content of the captured PNG file.
 */
async function captureWithoutPreviewStart(browser: Browser): Promise<Buffer> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.addInitScript(removeFloatColorBuffers);
    const { canvas } = await openSceneOfTwoVoxels(page);
    return await capture(page, canvas);
  } finally {
    await context.close();
  }
}

test('when the first draw of the preview throws, the editing view and the capture are what they would be without it', async ({
  page,
  browser,
}) => {
  test.setTimeout(FALLBACK_TEST_TIMEOUT_MS);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(failMultisampledImages);
  const { canvas, edit } = await openSceneOfTwoVoxels(page);
  const { away } = await viewportPoints(canvas);
  const toggle = previewSwitch(page);

  await toggle.click();
  await page.mouse.move(away.x, away.y);
  await canvas.focus();

  await expect(message(page, START_FAILED_MESSAGE)).toHaveCount(1);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAttribute('aria-disabled', 'true');
  // The same picture as before the switch was clicked, to the pixel.
  await expectCanvas(canvas, edit, true);

  // The capture falls back on the editing view: the same file as where no pass of the
  // preview was ever created.
  const captured = await capture(page, canvas);
  expect(captured.equals(await captureWithoutPreviewStart(browser))).toBe(true);
  await expectCanvas(canvas, edit, true);
  expect(errors).toEqual([]);
});

test('when a capture is what starts the preview and its first draw throws, the file and the editing view are what they would be without it', async ({
  page,
  browser,
}) => {
  test.setTimeout(FALLBACK_TEST_TIMEOUT_MS);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(failMultisampledImages);
  const { canvas, edit } = await openSceneOfTwoVoxels(page);

  // The image is drawn right after the failed start, in the same task.
  const captured = await capture(page, canvas);

  await expect(
    message(page, "l'aperçu n'a pas pu démarrer sur cette carte graphique"),
  ).toHaveCount(1);
  expect(captured.equals(await captureWithoutPreviewStart(browser))).toBe(true);
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, edit, true);
  expect(errors).toEqual([]);
});
