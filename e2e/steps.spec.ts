/**
 * End-to-end tests of the F2 scenarios on the production build, through the step
 * timeline: steps given to laid voxels, showing an earlier step, playing the replay to
 * the end, and the refusal of an edit on an earlier step. Scene changes are checked by
 * comparing canvas screenshots.
 */
import { expect, test, type Page } from '@playwright/test';

import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/**
 * Starts recording which step the timeline shows, each time it changes.
 *
 * @param page - Page of the test, with the timeline displayed.
 * @remarks Stores the steps in `window.shownSteps`, read back by {@link shownSteps}.
 */
async function recordShownSteps(page: Page): Promise<void> {
  await page.evaluate(() => {
    const strip = document.querySelector('[role="listbox"]');
    if (strip === null) throw new Error('The step strip is not displayed.');
    const steps: string[] = [];
    Object.assign(window, { shownSteps: steps });
    new MutationObserver(() => {
      const step = strip
        .querySelector('[aria-selected="true"]')
        ?.getAttribute('data-step');
      if (step !== undefined && step !== null && steps.at(-1) !== step) steps.push(step);
    }).observe(strip, {
      attributes: true,
      subtree: true,
      attributeFilter: ['aria-selected'],
    });
  });
}

/**
 * Reads the steps recorded since {@link recordShownSteps}.
 *
 * @param page - Page of the test.
 * @returns The step numbers shown, in order, without repeats.
 */
async function shownSteps(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const recorded: unknown = Reflect.get(window, 'shownSteps');
    if (!Array.isArray(recorded)) throw new Error('recordShownSteps was not called.');
    return recorded.map(Number);
  });
}

test('voxels laid before and after N belong to steps 1 and 2, and the timeline shows 2 steps', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const strip = page.getByRole('listbox', { name: 'Étapes' });
  const status = page.getByRole('contentinfo');

  await expect(strip.getByRole('option')).toHaveCount(1);
  await expect(status).toContainText('Étape 1 / 1 · 0 voxel');

  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);

  await expect(strip.getByRole('option')).toHaveCount(2);
  await expect(strip.getByRole('option', { name: 'Étape 1, 1 voxel' })).toBeVisible();
  await expect(
    strip.getByRole('option', { name: 'Étape 2, en cours, 1 voxel' }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(status).toContainText('Étape 2 / 2 · 2 voxels');
});

test('showing step 1 hides the voxels of step 2', async ({ page }) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();

  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);
  const stepOne = await canvas.screenshot();
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, stepOne, false);
  const stepTwo = await canvas.screenshot();

  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, stepOne, true);
  await expect(page.getByRole('contentinfo')).toContainText(
    'Étape 1 / 2 · 1 voxel · Relecture, édition bloquée',
  );

  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, stepTwo, true);
});

test('the replay shows the steps one after the other up to the last one', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  let complete = await canvas.screenshot();
  for (let step = 1; step <= 3; step += 1) {
    if (step > 1) await page.keyboard.press('n');
    await clickAndLeave(page, center, away);
    await expectCanvas(canvas, complete, false);
    complete = await canvas.screenshot();
  }

  // From the keyboard: the strip is one tab stop, Home goes to step 1, Space plays.
  await page.getByRole('option', { name: /^Étape 3,/ }).focus();
  await page.keyboard.press('Home');
  await expect(page.getByRole('option', { name: /^Étape 1,/ })).toBeFocused();
  await recordShownSteps(page);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible({ timeout: 5000 });
  expect(await shownSteps(page)).toEqual([2, 3]);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 3 / 3 · 3 voxels');
  // The tooltip of the focused step overlaps the bottom of the canvas: focus the canvas
  // (its ring is hidden for screenshots) before comparing.
  await canvas.focus();
  await expectCanvas(canvas, complete, true);
  await expect(page.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
    'aria-disabled',
  );
});

test('laying a voxel on an earlier step is refused with a message', async ({ page }) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 2 / 2 · 2 voxels');
  const stepTwo = await canvas.screenshot();

  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, stepTwo, false);
  const stepOne = await canvas.screenshot();

  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);

  // The messages are hidden for the screenshots (see openEditor), still in the page.
  const message = page
    .getByRole('status', { includeHidden: true })
    .filter({ hasText: 'Revenez à la dernière étape pour modifier la scène.' });
  await expect(message).toHaveCount(1);
  await expectCanvas(canvas, stepOne, true);
  await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 2 · 1 voxel');
});
