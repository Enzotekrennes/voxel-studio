/**
 * Helpers shared by the end-to-end tests. Not a test file.
 */
import type { Locator, Page } from '@playwright/test';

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
