/**
 * End-to-end tests of the F8 scenarios on the production build, through the editor
 * interface: a box dragged between two corners creates a solid block undone at once, a
 * box past the edge of the grid keeps the part inside it, Escape drops a box being
 * dragged, the fill recolors one connected region and only it, and the X symmetry lays
 * the mirror voxel with the voxel, both undone together. Voxel counts are read in the
 * status line of the timeline; colors are checked by comparing canvas screenshots.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  clickAndLeave,
  expectCanvas,
  openEditor,
  viewportPoints,
  type PagePoint,
} from './support';

/**
 * Status line of the timeline, which counts the voxels of the scene.
 *
 * @param page - Page of the test.
 * @returns The timeline region.
 */
function timeline(page: Page): Locator {
  return page.getByRole('contentinfo');
}

/**
 * Reads the dimensions shown while a box is dragged, « 12 × 4 × 8 ».
 *
 * @param page - Page of the test, with a box being dragged.
 * @returns The number of cells on each axis, in x, y, z order.
 */
async function draggedBoxSize(page: Page): Promise<number[]> {
  const text = await page.getByTestId('box-size').textContent();
  if (text === null) throw new Error('No box dimensions are shown.');
  return text.split('×').map((part) => Number(part.trim()));
}

/**
 * Presses the left button at a point and drags to another one, without releasing.
 *
 * @param page - Page of the test.
 * @param from - Where the drag starts.
 * @param to - Where the pointer stops.
 */
async function dragTo(page: Page, from: PagePoint, to: PagePoint): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Several moves, as a hand would make: each one updates the far corner.
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

test('Boîte creates a solid block between two corners, undone in one step', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await page.getByRole('button', { name: 'Boîte' }).click();
  await expect(page.getByRole('button', { name: 'Boîte' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dragTo(page, center, { x: center.x + 90, y: center.y + 40 });
  await expect(page.getByTestId('box-size')).toHaveText(/^\d+ × 1 × \d+$/);
  const [x = 0, y = 0, z = 0] = await draggedBoxSize(page);
  expect(x * z).toBeGreaterThan(1);
  // Nothing is created before the release.
  await expect(timeline(page)).toContainText('· 0 voxel');

  await page.mouse.up();
  await page.mouse.move(away.x, away.y);
  await expect(page.getByTestId('box-size')).toHaveCount(0);
  await expect(timeline(page)).toContainText(`· ${String(x * y * z)} voxels`);
  await expectCanvas(canvas, empty, false);

  await page.keyboard.press('Control+z');
  await expect(timeline(page)).toContainText('· 0 voxel');
  await expectCanvas(canvas, empty, true);
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('a box dragged past the edge of the grid creates the part inside it, without error', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const canvas = await openEditor(page);
  const { center } = await viewportPoints(canvas);
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');

  await page.keyboard.press('b');
  // Bottom left of the view: the table in front of the grid, outside its footprint.
  await dragTo(page, center, { x: box.x + 40, y: box.y + box.height - 40 });
  const [x = 0, y = 0, z = 0] = await draggedBoxSize(page);
  await page.mouse.up();

  // Clipped to the 32³ grid: the corner on the table outside it is brought back inside.
  expect(x).toBeGreaterThan(1);
  expect(z).toBeGreaterThan(1);
  expect(x).toBeLessThanOrEqual(32);
  expect(z).toBeLessThanOrEqual(32);
  await expect(timeline(page)).toContainText(`· ${String(x * y * z)} voxels`);
  expect(errors).toEqual([]);
});

test('Escape drops the box being dragged: nothing is created', async ({ page }) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await page.keyboard.press('b');
  await dragTo(page, center, { x: center.x + 80, y: center.y + 30 });
  await expect(page.getByTestId('box-size')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('box-size')).toHaveCount(0);
  await page.mouse.move(center.x + 120, center.y + 50, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(away.x, away.y);

  await expect(timeline(page)).toContainText('· 0 voxel');
  await expectCanvas(canvas, empty, true);
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('Remplissage recolors the connected region of one color, and only it', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  // Nearer the camera than the center, still on the grid, several cells away.
  const apart = { x: center.x - 60, y: center.y + 120 };

  // Two stacked voxels at the center (one region), one voxel apart from them.
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await page.mouse.move(away.x, away.y);
  const withoutApart = await canvas.screenshot();
  await clickAndLeave(page, apart, away);
  await expect(timeline(page)).toContainText('· 3 voxels');
  await expectCanvas(canvas, withoutApart, false);
  const before = await canvas.screenshot();
  const apartClip = {
    x: apart.x - 30,
    y: apart.y - 40,
    width: 60,
    height: 70,
  };
  const apartBefore = await page.screenshot({ clip: apartClip });

  await page.getByRole('gridcell', { name: /^Couleur 200,/ }).click();
  await page.getByRole('button', { name: 'Remplissage' }).click();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, before, false);
  const filled = await canvas.screenshot();
  await expect(timeline(page)).toContainText('· 3 voxels');
  // The voxel apart from the region keeps its color.
  expect((await page.screenshot({ clip: apartClip })).equals(apartBefore)).toBe(true);

  // One command for the whole region.
  await page.keyboard.press('Control+z');
  await expectCanvas(canvas, before, true);

  // Painting only the top voxel gives another picture: the fill also changed the one
  // under it.
  await page.getByRole('button', { name: 'Peindre' }).click();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, before, false);
  expect((await canvas.screenshot()).equals(filled)).toBe(false);
});

test('with the X symmetry, a voxel is laid with its mirror, and one undo removes both', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const offCenter = { x: center.x + 100, y: center.y + 20 };

  await page.getByRole('button', { name: 'Symétrie désactivée' }).click();
  await page
    .getByRole('menu', { name: 'Axes de symétrie' })
    .getByRole('menuitemcheckbox', { name: /Axe X/ })
    .click();
  await page.keyboard.press('Escape');
  // The focus leaves the button, so that its tooltip, drawn over the view, goes away.
  await canvas.focus();
  const toggle = page.getByRole('button', { name: 'Symétrie : X' });
  await expect(toggle).toHaveText('X');
  await page.mouse.move(away.x, away.y);
  const planeOnly = await canvas.screenshot();

  await clickAndLeave(page, offCenter, away);
  await expect(timeline(page)).toContainText('· 2 voxels');
  await expectCanvas(canvas, planeOnly, false);

  await page.keyboard.press('Control+z');
  await expect(timeline(page)).toContainText('· 0 voxel');
  await expectCanvas(canvas, planeOnly, true);

  // S turns the mirror off: the next voxel is laid alone.
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie désactivée' })).toBeVisible();
  await clickAndLeave(page, offCenter, away);
  await expect(timeline(page)).toContainText('· 1 voxel');
});
