/**
 * Smoke tests of the production build: the page loads in a real browser, applies the
 * design tokens, draws the demonstration scene in the viewport and lets the camera orbit.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Counts the distinct pixel colors of an element as it appears on screen.
 *
 * @param page - Page that holds the element; used to decode the screenshot.
 * @param target - Element to capture.
 * @returns The number of different RGBA values in a screenshot of the element.
 */
async function countDistinctColors(page: Page, target: Locator): Promise<number> {
  const screenshot = await target.screenshot();
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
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

test('the built application loads with its design tokens and without errors', async ({
  page,
}) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));

  await page.goto('/');

  await expect(page).toHaveTitle('Voxel Studio');
  await expect(page.locator('canvas')).toBeVisible();

  // The stylesheet with the design tokens must be part of the bundle.
  const backgroundToken = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim(),
  );
  expect(backgroundToken).not.toBe('');

  expect(pageErrors).toEqual([]);
});

test('the viewport fills the window and draws the demonstration scene', async ({
  page,
}) => {
  await page.goto('/');
  const canvas = page.locator('canvas');

  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).toEqual({ x: 0, y: 0, width: 1280, height: 800 });

  // A blank or single-color canvas has one color; the lit scene with its backdrop
  // gradient, table, grid and voxels has many.
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
});

test('dragging with the right button orbits the camera', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  const before = await canvas.screenshot();

  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(840, 440, { steps: 5 });
  await page.mouse.up({ button: 'right' });

  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
});
