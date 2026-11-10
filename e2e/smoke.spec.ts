/**
 * Smoke tests of the production build: the page loads in a real browser, applies the
 * design tokens, lays out the editor around the viewport, draws the empty first scene
 * and lets the camera move.
 */
import { expect, test } from '@playwright/test';

import { countDistinctColors, openEditor } from './support';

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

test('the viewport fills the space left by the top bar, the tools and the palette', async ({
  page,
}) => {
  await page.goto('/');
  const canvas = page.locator('canvas');

  await expect(page.getByRole('banner')).toContainText('Voxel Studio');
  await expect(page.getByRole('toolbar', { name: 'Outils' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Palette' })).toBeVisible();

  // 1280 × 800 window: 48px top bar, 56px tool column, 296px palette panel, no timeline yet.
  expect(await canvas.boundingBox()).toEqual({ x: 56, y: 48, width: 928, height: 752 });
  // A blank or single-color canvas has one color; the backdrop gradient, the table and
  // the grid have many.
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await expect(canvas).toBeFocused();
});

test('the camera orbits, pans and zooms with the mouse', async ({ page }) => {
  const canvas = await openEditor(page);
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  const steps: (() => Promise<void>)[] = [
    async () => {
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(middle.x + 200, middle.y + 40, { steps: 5 });
      await page.mouse.up({ button: 'right' });
    },
    async () => {
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(middle.x - 120, middle.y + 60, { steps: 5 });
      await page.mouse.up({ button: 'middle' });
    },
    async () => {
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.wheel(0, -400);
    },
  ];

  for (const step of steps) {
    const before = await canvas.screenshot();
    await step();
    await page.mouse.move(box.x + 24, box.y + 24);
    await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  }
});

test('a window narrower than 1024px shows a message instead of the editor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/');

  await expect(page.getByRole('main')).toContainText(
    'Voxel Studio se manipule à la souris et au clavier',
  );
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(768);
});
