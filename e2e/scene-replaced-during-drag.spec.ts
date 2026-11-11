/**
 * End-to-end tests of a scene replaced while a stroke is being dragged: the new scene
 * (a fresh one made with the keyboard, or a file opened over the old one) must hold
 * nothing of the stroke, no error may reach the console, and there must be nothing to
 * undo afterwards. Each editing tool is tried, with and without the symmetry, because
 * each one ends its stroke through the same code path but writes different cells.
 */
import { expect, test, type Page } from '@playwright/test';

import { answerConfirmations, expectFooter, projectFile } from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints, type PagePoint } from './support';

/** Number of voxels laid in the first scene before the drag, one above the other. */
const INITIAL_VOXELS = 3;

/** Edge of the scene of the file opened over the first scene, in voxels. */
const FILE_SIZE = 16;

/**
 * Voxels of the file opened over the first scene: a floor one voxel thick, so that the
 * ray through any point of the view meets a voxel whatever the tool, and a stroke that
 * leaked into this scene would change it (laid on top, erased, or repainted).
 */
const FILE_VOXELS = Array.from({ length: FILE_SIZE * FILE_SIZE }, (_, index) => ({
  x: index % FILE_SIZE,
  y: 0,
  z: Math.floor(index / FILE_SIZE),
  color: 2,
  step: 1,
}));

/** What the footer shows for the opened file. */
const FILE_FOOTER = `Étape 1 / 1 · ${String(FILE_VOXELS.length)} voxels`;

/** Tools of the editor with their keyboard shortcut. */
const TOOLS = [
  { name: 'Ajouter', key: 'a' },
  { name: 'Supprimer', key: 'e' },
  { name: 'Peindre', key: 'p' },
] as const;

/**
 * Moves the pointer along a short horizontal line, in several steps.
 *
 * @param page - Page of the test.
 * @param from - Starting point.
 * @param steps - Number of moves of 14 pixels each.
 */
async function dragAlong(page: Page, from: PagePoint, steps: number): Promise<void> {
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + step * 14, from.y + (step % 2) * 6);
  }
}

/**
 * Replaces the scene with a new one while the mouse button is held down.
 *
 * @param page - Page of the test, with a confirmation answered by the test.
 */
async function replaceWithNewScene(page: Page): Promise<void> {
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expect(dialog).toBeVisible();
  // The keyboard submits the form: a click would press the mouse button a second time.
  await dialog.getByLabel('Largeur (X)').press('Enter');
  await expect(dialog).toBeHidden();
}

/**
 * Replaces the scene with a file while the mouse button is held down.
 *
 * @param page - Page of the test, with a confirmation answered by the test.
 */
async function replaceWithFile(page: Page): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (
    await choosing
  ).setFiles({
    name: 'replacement.voxstudio',
    mimeType: 'application/json',
    buffer: projectFile({
      size: { x: FILE_SIZE, y: FILE_SIZE, z: FILE_SIZE },
      voxels: FILE_VOXELS,
    }),
  });
  await expectFooter(page, FILE_FOOTER);
}

for (const replacement of ['new scene', 'opened file'] as const) {
  for (const symmetry of [false, true]) {
    for (const tool of TOOLS) {
      test(`${tool.name} stroke dropped when a ${replacement} replaces the scene${symmetry ? ' (symmetry on)' : ''}`, async ({
        page,
      }) => {
        const problems: string[] = [];
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (line) => {
          if (line.type() === 'error') problems.push(line.text());
        });
        answerConfirmations(page, 'accept');

        const canvas = await openEditor(page);
        const { center, away } = await viewportPoints(canvas);
        for (let voxel = 0; voxel < INITIAL_VOXELS; voxel += 1) {
          await clickAndLeave(page, center, away);
        }
        await expectFooter(page, `Étape 1 / 1 · ${String(INITIAL_VOXELS)} voxels`);

        // Another color than the voxels have, so that painting them changes something.
        await page.getByRole('gridcell', { name: /^Couleur 20,/ }).click();
        if (symmetry) await page.keyboard.press('s');
        await page.keyboard.press(tool.key);
        await page.mouse.move(center.x, center.y);
        await page.mouse.down();
        await dragAlong(page, center, 6);

        if (replacement === 'new scene') await replaceWithNewScene(page);
        else await replaceWithFile(page);

        // The stroke goes on over the new scene, then ends.
        await dragAlong(page, { x: center.x + 84, y: center.y }, 8);
        await page.mouse.up();
        await page.mouse.move(away.x, away.y);

        await expectFooter(page, replacement === 'new scene' ? '· 0 voxel' : FILE_FOOTER);
        await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
          'aria-disabled',
          'true',
        );
        await expect(page.getByRole('button', { name: 'Rétablir' })).toHaveAttribute(
          'aria-disabled',
          'true',
        );
        // Undo has nothing to undo: the new scene stays as it is.
        await page.keyboard.press('Control+z');
        await expectFooter(page, replacement === 'new scene' ? '· 0 voxel' : FILE_FOOTER);
        expect(problems).toEqual([]);
      });
    }
  }
}
