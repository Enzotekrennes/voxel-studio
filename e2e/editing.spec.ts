/**
 * End-to-end tests of mouse editing on the production build: hovering the ground shows
 * the cursor, a left click lays a voxel, Ctrl+Z removes it and Ctrl+Y brings it back.
 * The page exposes no editing interface yet, so the tests compare what the canvas shows.
 */
import { expect, test } from '@playwright/test';

import { countDistinctColors } from './support';

/**
 * A point of the canvas over an empty ground cell of the demonstration scene: the center
 * of cell (2, 0, 29), in the front left corner of the grid, beside the lawn. Computed by
 * projecting that cell with the initial camera in the 1280 × 800 test window.
 */
const EMPTY_GROUND = { x: 293, y: 558 };

/** A point of the canvas far from the grid, over the backdrop: no cursor is shown there. */
const AWAY = { x: 100, y: 100 };

test('a left click on the ground lays a voxel, Ctrl+Z removes it, Ctrl+Y restores it', async ({
  page,
}) => {
  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await page.mouse.move(AWAY.x, AWAY.y);
  const initial = await canvas.screenshot();

  // Hovering the ground previews the voxel to place.
  await page.mouse.move(EMPTY_GROUND.x, EMPTY_GROUND.y);
  await expect.poll(async () => (await canvas.screenshot()).equals(initial)).toBe(false);

  // Moving the pointer away hides the cursor again: only a real voxel changes the image.
  await page.mouse.move(AWAY.x, AWAY.y);
  await expect.poll(async () => (await canvas.screenshot()).equals(initial)).toBe(true);

  await page.mouse.move(EMPTY_GROUND.x, EMPTY_GROUND.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(AWAY.x, AWAY.y);
  await expect.poll(async () => (await canvas.screenshot()).equals(initial)).toBe(false);
  const withVoxel = await canvas.screenshot();

  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await canvas.screenshot()).equals(initial)).toBe(true);

  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await canvas.screenshot()).equals(withVoxel)).toBe(true);
});

test('a right click lays no voxel', async ({ page }) => {
  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await page.mouse.move(AWAY.x, AWAY.y);
  const initial = await canvas.screenshot();

  await page.mouse.move(EMPTY_GROUND.x, EMPTY_GROUND.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(AWAY.x, AWAY.y);

  // A right click without movement neither turns the camera nor edits the scene.
  await expect.poll(async () => (await canvas.screenshot()).equals(initial)).toBe(true);
});
