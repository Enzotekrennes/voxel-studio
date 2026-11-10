/**
 * End-to-end tests of the F1 scenarios on the production build, through the editor
 * interface: new 32³ scene, laying voxels on the grid then on a face, removing, painting,
 * undo ×3 / redo ×3, refusal of an invalid size, and the keyboard path through the
 * tools and the palette. Scene changes are checked by comparing canvas screenshots.
 */
import { expect, test } from '@playwright/test';

import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

test('the dialog creates an empty 32³ scene, replacing the current one', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);

  await page.getByRole('button', { name: 'Nouveau' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expect(dialog.getByLabel('Largeur (X)')).toHaveValue('32');
  await expect(dialog.getByLabel('Hauteur (Y)')).toHaveValue('32');
  await expect(dialog.getByLabel('Profondeur (Z)')).toHaveValue('32');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();

  await expect(dialog).toBeHidden();
  // The messages are hidden for the screenshots (see openEditor), still in the page.
  await expect(page.getByRole('status', { includeHidden: true })).toHaveText(
    'Nouvelle scène de 32 × 32 × 32 voxels.',
  );
  // Same size and camera as the first scene, and nothing laid: the same picture.
  await expectCanvas(canvas, empty, true);
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('Ajouter lays a voxel on the grid then on its face; Supprimer and Peindre act on the aimed voxel', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);
  const oneVoxel = await canvas.screenshot();

  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, oneVoxel, false);
  const twoVoxels = await canvas.screenshot();

  // The ray meets the second voxel first: removing it gives back the first picture.
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('button', { name: 'Supprimer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, oneVoxel, true);

  // Painting the remaining voxel with another color changes it, and only its color.
  await page.getByRole('gridcell', { name: /^Couleur 200,/ }).click();
  await page.getByRole('button', { name: 'Peindre' }).click();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, oneVoxel, false);
  const painted = await canvas.screenshot();
  expect(painted.equals(twoVoxels)).toBe(false);
  expect(painted.equals(empty)).toBe(false);
});

test('three actions are undone three times, then redone three times', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const initial = await canvas.screenshot();

  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await page.getByRole('gridcell', { name: /^Couleur 120,/ }).click();
  await page.getByRole('button', { name: 'Peindre' }).click();
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, initial, false);
  const final = await canvas.screenshot();

  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Control+z');
  await expectCanvas(canvas, initial, true);
  const undo = page.getByRole('button', { name: 'Annuler' });
  await expect(undo).toHaveAttribute('aria-disabled', 'true');

  const redo = page.getByRole('button', { name: 'Rétablir' });
  for (let press = 0; press < 3; press += 1) await redo.click();
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, final, true);
  await expect(redo).toHaveAttribute('aria-disabled', 'true');
});

test('a size of 0 or 300 shows an error under the field and creates nothing', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await page.mouse.move(away.x, away.y);
  const withVoxel = await canvas.screenshot();

  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  const width = dialog.getByLabel('Largeur (X)');
  const create = dialog.getByRole('button', { name: 'Créer la scène' });

  for (const [size, message] of [
    ['0', 'Entre 1 et 256.'],
    ['300', 'Entre 1 et 256.'],
    ['', 'Saisissez une taille.'],
    ['1.5', 'Saisissez un nombre entier.'],
  ] as const) {
    await width.fill(size);
    await expect(dialog.getByText(message)).toBeVisible();
    await expect(width).toHaveAttribute('aria-invalid', 'true');
    await expect(create).toHaveAttribute('aria-disabled', 'true');
    // The button is aria-disabled: still focusable, so a click reaches it and must do nothing.
    await create.click({ force: true });
    await width.press('Enter');
    await expect(dialog).toBeVisible();
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The scene with its voxel is still there.
  await expectCanvas(canvas, withVoxel, true);
});

test('the tools and the palette are usable from the keyboard', async ({ page }) => {
  await openEditor(page);
  const canvas = page.locator('canvas');
  await expect(canvas).toBeFocused();

  // Tab order: top bar, tools, viewport, palette.
  await page.keyboard.press('Shift+Tab');
  const add = page.getByRole('button', { name: 'Ajouter' });
  await expect(add).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const remove = page.getByRole('button', { name: 'Supprimer' });
  await expect(remove).toBeFocused();
  await expect(page.getByRole('tooltip', { name: 'Supprimer' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(remove).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Tab');
  await expect(canvas).toBeFocused();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Peindre' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Tab');
  await expect(page.getByRole('gridcell', { name: /^Couleur 1,/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('gridcell', { name: /^Couleur 18,/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('complementary', { name: 'Palette' })).toContainText(
    'Couleur 18',
  );

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Raccourcis' })).toBeFocused();
  await page.keyboard.press('Enter');
  const help = page.getByRole('dialog', { name: 'Raccourcis' });
  await expect(help).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(page.getByRole('button', { name: 'Raccourcis' })).toBeFocused();
});
