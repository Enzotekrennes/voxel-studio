/**
 * Helpers shared by the end-to-end tests: decoding canvas screenshots, pointing at the
 * 3D view, adding style rules to the page, waiting for the first picture of the 3D view,
 * and opening the editor in a state where canvas screenshots can be compared.
 * Not a test file.
 */
import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Counts the distinct pixel colors of an element as it appears on screen.
 *
 * @param page - Page that holds the element; used to decode the screenshot.
 * @param target - Element to capture.
 * @returns The number of different RGBA values in a screenshot of the element.
 */
export async function countDistinctColors(page: Page, target: Locator): Promise<number> {
  const screenshot = await target.screenshot();
  return page.evaluate(async (base64) => {
    // Decoded from the bytes rather than through an image address: the Content Security
    // Policy of the application allows no `data:` image.
    const png = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (context === null)
      throw new Error('No 2D canvas context to decode the screenshot.');
    context.drawImage(image, 0, 0);
    const pixels = new Uint32Array(
      context.getImageData(0, 0, image.width, image.height).data.buffer,
    );
    return new Set(pixels).size;
  }, screenshot.toString('base64'));
}

/** A point of the page, in CSS pixels. */
export interface PagePoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Points of the 3D view used by the tests.
 *
 * - `center`: the middle of the canvas. The camera of a new scene looks at the middle of
 *   the grid from above, so the ray through this point reaches the ground inside the
 *   grid; after a voxel is laid there, the same ray hits that voxel, and a voxel laid on
 *   the face it hits is the first one the ray meets next time. Clicking it again and
 *   again therefore stacks, removes or paints along one line of sight, whatever the
 *   exact camera angle.
 * - `away`: near the top left corner of the canvas, over the backdrop above the table,
 *   where no cursor is drawn.
 *
 * @param canvas - The canvas of the viewport.
 * @returns The two points.
 * @throws Error when the canvas is not displayed.
 */
export async function viewportPoints(
  canvas: Locator,
): Promise<{ readonly center: PagePoint; readonly away: PagePoint }> {
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  return {
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    away: { x: box.x + 24, y: box.y + 24 },
  };
}

/**
 * Adds style rules to the page, on top of its own, until the page is left or reloaded.
 *
 * The rules go into a stylesheet built by script and adopted by the document, not into a
 * `<style>` element: the Content Security Policy of the application refuses inline
 * styles, including those a test would inject.
 *
 * @param page - Page of the test, with a document loaded.
 * @param css - The rules. To override the application, mark the declarations
 *   `!important`; among rules added this way, the last added wins.
 * @returns A function that removes these rules from the page.
 */
export async function addPageStyles(
  page: Page,
  css: string,
): Promise<() => Promise<void>> {
  const sheet = await page.evaluateHandle((rules) => {
    const added = new CSSStyleSheet();
    added.replaceSync(rules);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, added];
    return added;
  }, css);
  return async () => {
    await sheet.evaluate((added) => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (adopted) => adopted !== added,
      );
    });
    await sheet.dispose();
  };
}

/**
 * Time given to the 3D view to show its first picture, in milliseconds, where an
 * assertion gets 5 s by default.
 *
 * Only this wait is longer, because only it starts a renderer: the first capture of a
 * page covers the creation of the graphics context, the compilation of the shaders by
 * the software renderer and the first frame, and it is a single call (screenshot, then
 * decoding) that the poll drops without a value when the time is up. With the default
 * 8 workers it takes about 1 s, three to five times a later capture of the same page;
 * it reaches 6 s when 48 workers share the processor, and went over the default in the
 * first tests of a run started on a machine that had been idle for long. 15 s is three
 * times the default and half the time of a test, so a view that never draws still fails
 * here, on its own message, before the test times out.
 */
export const FIRST_PAINT_TIMEOUT_MS = 15_000;

/**
 * Waits until the 3D view shows its first picture, after a page load, a reload or a
 * start of the view. A blank or single-color canvas has one color; the backdrop
 * gradient, the table and the grid have many.
 *
 * @param page - Page of the test, with the editor loaded or loading.
 * @param timeout - Time given to the view to be drawn, in milliseconds; more than
 *   {@link FIRST_PAINT_TIMEOUT_MS} only for a test that loads the machine on purpose.
 * @returns The canvas of the viewport.
 * @throws When the view is not drawn in time: the assertion fails, and the test with it.
 */
export async function drawnCanvas(
  page: Page,
  timeout = FIRST_PAINT_TIMEOUT_MS,
): Promise<Locator> {
  const canvas = page.locator('canvas');
  await expect
    .poll(() => countDistinctColors(page, canvas), {
      message: 'The 3D view shows its first picture',
      timeout,
    })
    .toBeGreaterThan(200);
  return canvas;
}

/**
 * Opens the editor and waits until the 3D view is drawn. Hides what is drawn over the
 * canvas and changes with the interface rather than with the scene (tool hint, messages,
 * focus ring), so that two canvas screenshots differ only when the scene does.
 *
 * @param page - Page of the test.
 * @returns The canvas of the viewport.
 */
export async function openEditor(page: Page): Promise<Locator> {
  await page.goto('/');
  await addPageStyles(
    page,
    '.viewport-hint, .toast-region { visibility: hidden !important; } canvas { outline: none !important; } .viewport::after { display: none !important; }',
  );
  return drawnCanvas(page);
}

/**
 * Clicks with the left button at a point of the page, then moves the pointer away so
 * that the hover cursor does not show in the next screenshot.
 *
 * @param page - Page of the test.
 * @param at - Where to click.
 * @param away - Where to leave the pointer afterwards.
 */
export async function clickAndLeave(
  page: Page,
  at: PagePoint,
  away: PagePoint,
): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(away.x, away.y);
}

/**
 * Waits until the canvas shows exactly a previous screenshot, or something else.
 *
 * @param canvas - The canvas of the viewport.
 * @param reference - Screenshot to compare with.
 * @param same - `true` to wait for an identical image, `false` for a different one.
 */
export async function expectCanvas(
  canvas: Locator,
  reference: Buffer,
  same: boolean,
): Promise<void> {
  await expect.poll(async () => (await canvas.screenshot()).equals(reference)).toBe(same);
}
