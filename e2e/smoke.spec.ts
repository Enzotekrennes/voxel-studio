/**
 * Smoke tests of the production build: the page loads in a real browser, applies the
 * design tokens, draws the demonstration scene in the viewport and lets the camera orbit.
 */
import { expect, test } from '@playwright/test';

import { countDistinctColors } from './support';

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
