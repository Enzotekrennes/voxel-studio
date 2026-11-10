/**
 * Smoke test of the production build: the page loads in a real browser, mounts the
 * application, applies the design tokens and reports no runtime error.
 */
import { expect, test } from '@playwright/test';

test('the built application loads and renders its heading without errors', async ({
  page,
}) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));

  await page.goto('/');

  await expect(page).toHaveTitle('Voxel Studio');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Voxel Studio' }),
  ).toBeVisible();

  // The stylesheet with the design tokens must be part of the bundle.
  const backgroundToken = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim(),
  );
  expect(backgroundToken).not.toBe('');

  expect(pageErrors).toEqual([]);
});
