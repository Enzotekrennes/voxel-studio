/**
 * Acceptance tests of F2 (steps and replay timeline), written from the outside. Which
 * step a voxel carries is read back from the `.voxstudio` file that "Enregistrer"
 * downloads; what the replay shows is checked against canvas screenshots of reference
 * scenes opened from hand-made files (a scene viewed up to step 2 must look exactly like
 * a scene that has only steps 1 and 2). Screenshots go to `tests/evidence/f2/`.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  saveAndRead,
  sortedVoxels,
  type FileVoxel,
} from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints, type PagePoint } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f2';

/** Three voxels on three steps, far enough apart not to hide each other. */
const THREE_STEPS: FileVoxel[] = [
  { x: 3, y: 0, z: 3, color: 1, step: 1 },
  { x: 7, y: 0, z: 3, color: 2, step: 2 },
  { x: 11, y: 0, z: 3, color: 3, step: 3 },
];

/** Colors of the three-step scene. */
const COLORS = {
  1: [220, 40, 40, 255],
  2: [40, 200, 60, 255],
  3: [50, 80, 230, 255],
} as const;

/** The three-step scene as a file; `keep` limits it to the first steps. */
function threeStepsFile(keep = 3): Buffer {
  return projectFile({
    size: { x: 16, y: 16, z: 16 },
    colors: COLORS,
    voxels: THREE_STEPS.slice(0, keep),
    stepCount: keep,
  });
}

/** Screenshot of the canvas with the pointer away from the scene. */
async function shot(page: Page, canvas: Locator, away: PagePoint): Promise<Buffer> {
  await page.mouse.move(away.x, away.y);
  return canvas.screenshot();
}

/** Waits for the canvas to settle on one of the reference pictures. */
async function expectShows(canvas: Locator, reference: Buffer, same = true) {
  await expect.poll(async () => (await canvas.screenshot()).equals(reference)).toBe(same);
}

/** Opens a hand-made scene and returns the canvas and the points of the view. */
async function openScene(page: Page, content: Buffer) {
  const canvas = await openEditor(page);
  const points = await viewportPoints(canvas);
  await openProjectBytes(page, content);
  return { canvas, ...points };
}

/** Records the step the strip shows each time it changes, in `window.shownSteps`. */
async function recordShownSteps(page: Page): Promise<void> {
  await page.evaluate(() => {
    const strip = document.querySelector('[role="listbox"]');
    if (strip === null) throw new Error('The step strip is not displayed.');
    const steps: string[] = [];
    Object.assign(window, { shownSteps: steps });
    const read = () => {
      const step = strip
        .querySelector('[aria-selected="true"]')
        ?.getAttribute('data-step');
      if (step !== undefined && step !== null && steps.at(-1) !== step) steps.push(step);
    };
    new MutationObserver(read).observe(strip, {
      attributes: true,
      subtree: true,
      attributeFilter: ['aria-selected'],
    });
  });
}

/** Steps recorded since {@link recordShownSteps}. */
async function shownSteps(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const recorded: unknown = Reflect.get(window, 'shownSteps');
    if (!Array.isArray(recorded)) throw new Error('recordShownSteps was not called.');
    return recorded.map(Number);
  });
}

test('F2.1 voxels laid before and after N carry steps 1 and 2, and the timeline shows 2 steps', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const strip = page.getByRole('listbox', { name: 'Étapes' });
  await expect(strip.getByRole('option')).toHaveCount(1);

  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);

  await expect(strip.getByRole('option')).toHaveCount(2);
  await expectFooter(page, 'Étape 2 / 2 · 5 voxels');
  const { project } = await saveAndRead(page);
  expect(project.stepCount).toBe(2);
  expect(project.currentStep).toBe(2);
  const byStep = (step: number) => project.voxels.filter((voxel) => voxel.step === step);
  expect(byStep(1)).toHaveLength(2);
  expect(byStep(2)).toHaveLength(3);
  expect(project.voxels).toHaveLength(5);
  await page.screenshot({ path: `${EVIDENCE}/two-steps.png` });

  // The "Étape suivante" button does the same as N, and the strip names both steps.
  await expect(strip.getByRole('option', { name: 'Étape 1, 2 voxels' })).toBeVisible();
  await expect(
    strip.getByRole('option', { name: 'Étape 2, en cours, 3 voxels' }),
  ).toBeVisible();
});

test('F2.1b N is refused on an empty step and twice in a row creates one step only', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const strip = page.getByRole('listbox', { name: 'Étapes' });

  // Empty first step: refused with a message, still one step.
  await page.keyboard.press('n');
  await expect(message(page, 'status', "L'étape en cours est vide")).toHaveCount(1);
  await expect(strip.getByRole('option')).toHaveCount(1);

  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await page.getByRole('button', { name: 'Étape suivante' }).click({ force: true });
  await expect(strip.getByRole('option')).toHaveCount(2);
  const { project } = await saveAndRead(page);
  expect(project.stepCount).toBe(2);
  expect(project.currentStep).toBe(2);
});

test('F2.1c undoing after N removes the voxel but keeps the step, and the next voxel takes it', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const strip = page.getByRole('listbox', { name: 'Étapes' });

  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');

  await page.keyboard.press('Control+z');
  await expectFooter(page, 'Étape 2 / 2 · 1 voxel');
  await expect(strip.getByRole('option')).toHaveCount(2);
  await expect(
    strip.getByRole('option', { name: 'Étape 2, en cours, vide' }),
  ).toBeVisible();

  // The next voxel goes to the (empty) current step 2, not back to step 1.
  await clickAndLeave(page, center, away);
  let voxels = sortedVoxels((await saveAndRead(page)).project.voxels);
  expect(voxels.map((voxel) => voxel.step).sort()).toEqual([1, 2]);

  // Undo both voxels: step 1 is empty too; N is refused, steps stay.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectFooter(page, 'Étape 2 / 2 · 0 voxel');
  await page.keyboard.press('n');
  await expect(strip.getByRole('option')).toHaveCount(2);

  // Redo restores the voxels with their steps.
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  voxels = sortedVoxels((await saveAndRead(page)).project.voxels);
  expect(voxels.map((voxel) => voxel.step).sort()).toEqual([1, 2]);
});

test('F2.2 with the timeline on step 2 of 3, only the voxels of steps 1 and 2 are visible', async ({
  page,
}) => {
  const { canvas, away } = await openScene(page, threeStepsFile());
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  const full = await shot(page, canvas, away);

  // References: the same scene limited to its first steps, opened from a file.
  await openProjectBytes(page, threeStepsFile(2));
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  const stepsOneAndTwo = await shot(page, canvas, away);
  await openProjectBytes(page, threeStepsFile(1));
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  const stepOne = await shot(page, canvas, away);
  expect(stepOne.equals(stepsOneAndTwo)).toBe(false);
  expect(stepsOneAndTwo.equals(full)).toBe(false);

  await openProjectBytes(page, threeStepsFile());
  await expectShows(canvas, full);
  await page.getByRole('option', { name: /^Étape 2,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectFooter(page, 'Étape 2 / 3 · 2 voxels · Relecture, édition bloquée');
  await expectShows(canvas, stepsOneAndTwo);
  await canvas.screenshot({ path: `${EVIDENCE}/timeline-on-step-2.png` });

  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectShows(canvas, stepOne);

  await page.getByRole('option', { name: /^Étape 3,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectShows(canvas, full);
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  // Viewing never changes the file: all three voxels keep their steps.
  const { project } = await saveAndRead(page);
  expect(sortedVoxels(project.voxels)).toEqual(sortedVoxels(THREE_STEPS));
});

test('F2.3 playing the replay shows the steps one after the other up to the last one', async ({
  page,
}) => {
  const { canvas, away } = await openScene(page, threeStepsFile());
  const full = await shot(page, canvas, away);
  await openProjectBytes(page, threeStepsFile(2));
  const second = await shot(page, canvas, away);
  await openProjectBytes(page, threeStepsFile(1));
  const first = await shot(page, canvas, away);
  const references = [first, second, full];
  await openProjectBytes(page, threeStepsFile());
  await expectShows(canvas, full);

  await recordShownSteps(page);
  await page.getByRole('button', { name: 'Lire' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expectFooter(page, 'Lecture en cours');

  // Sample the picture while the replay runs, and keep the order of the references seen.
  const seen: number[] = [];
  const started = Date.now();
  while (Date.now() - started < 4000) {
    const current = await canvas.screenshot();
    const found = references.findIndex((reference) => reference.equals(current));
    if (found >= 0 && seen.at(-1) !== found) seen.push(found);
    if (seen.at(-1) === 2 && seen.length > 1) break;
  }
  expect(seen).toEqual([0, 1, 2]);
  expect(await shownSteps(page)).toEqual([1, 2, 3]);
  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible();
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expect(page.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
    'aria-disabled',
  );
});

test('F2.3b the replay can be paused on a step, resumed, and played at double speed', async ({
  page,
}) => {
  await openScene(page, threeStepsFile());
  await page.getByLabel('Vitesse de lecture').selectOption({ label: '0,5×' });
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.getByRole('button', { name: 'Lire' }).click();
  await expectFooter(page, 'Étape 2 / 3');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible();
  await expectFooter(page, 'Étape 2 / 3 · 2 voxels · Relecture, édition bloquée');
  // Paused: the step does not move any more.
  await page.waitForTimeout(2200);
  await expectFooter(page, 'Étape 2 / 3');

  await page.getByLabel('Vitesse de lecture').selectOption({ label: '2×' });
  const started = Date.now();
  await page.getByRole('button', { name: 'Lire' }).click();
  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible({ timeout: 5000 });
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  expect(Date.now() - started).toBeLessThan(1500);
});

test('F2.4 laying a voxel while the timeline is on an earlier step is refused with a message', async ({
  page,
}) => {
  const { canvas, center, away } = await openScene(page, threeStepsFile());
  await page.getByRole('option', { name: /^Étape 2,/ }).click();
  await page.mouse.move(away.x, away.y);
  const viewed = await canvas.screenshot();

  await page.keyboard.press('a');
  await clickAndLeave(page, center, away);
  await expect(
    message(page, 'status', 'Revenez à la dernière étape pour modifier la scène.'),
  ).toHaveCount(1);
  // Nothing changed, in the picture or in the data.
  await expectShows(canvas, viewed);
  await expectFooter(page, 'Étape 2 / 3 · 2 voxels');
  let { project } = await saveAndRead(page);
  expect(sortedVoxels(project.voxels)).toEqual(sortedVoxels(THREE_STEPS));

  // The other tools and the history are locked too.
  for (const key of ['e', 'p', 'r', 'b']) {
    await page.keyboard.press(key);
    await clickAndLeave(page, center, away);
  }
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.keyboard.press('n');
  ({ project } = await saveAndRead(page));
  expect(sortedVoxels(project.voxels)).toEqual(sortedVoxels(THREE_STEPS));
  expect(project.stepCount).toBe(3);
  await page.screenshot({ path: `${EVIDENCE}/edit-refused.png` });

  // Back on the last step, editing works again.
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await page.keyboard.press('a');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 3 / 3 · 4 voxels');
});

test('F2.edge reloading the page in the middle of a replay brings the whole scene back, editable', async ({
  page,
}) => {
  const { center, away } = await openScene(page, threeStepsFile());
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.getByRole('button', { name: 'Lire' }).click();
  await expectFooter(page, 'Lecture en cours');
  // Let the autosave of the opened file happen, then reload while playing.
  await page.waitForTimeout(1000);
  await page.reload();

  await expect(page.locator('canvas')).toBeVisible();
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible();
  await page.keyboard.press('a');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 3 / 3 · 4 voxels');
});

test('F2.edge opening a valid file during a replay replaces the scene and unlocks editing', async ({
  page,
}) => {
  const { center, away } = await openScene(page, threeStepsFile());
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await page.getByRole('button', { name: 'Lire' }).click();
  await expectFooter(page, 'Lecture en cours');

  // While playing, open a different scene with 2 steps.
  const other = projectFile({
    size: { x: 8, y: 8, z: 8 },
    voxels: [
      { x: 1, y: 0, z: 1, color: 5, step: 1 },
      { x: 2, y: 0, z: 1, color: 5, step: 2 },
    ],
  });
  await openProjectBytes(page, other, 'autre.voxstudio');
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await expect(page.getByRole('button', { name: 'Lire' })).toBeVisible();
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(2);
  // Wait longer than a replay tick: the old replay must not keep running.
  await page.waitForTimeout(1300);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await expect(page.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
    'aria-disabled',
  );
  await page.keyboard.press('a');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 2 / 2 · 3 voxels');

  // Same while parked on an earlier step (replay paused there).
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await expectFooter(page, 'Relecture, édition bloquée');
  await openProjectBytes(page, threeStepsFile(), 'trois.voxstudio');
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expect(page.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
    'aria-disabled',
  );
});

test('F2.edge a scene with 300 steps keeps the timeline usable and the page free of scrollbars', async ({
  page,
}) => {
  const voxels: FileVoxel[] = [];
  for (let step = 1; step <= 300; step += 1) {
    voxels.push({ x: step % 64, y: Math.floor(step / 64), z: 0, color: 1, step });
  }
  await openEditor(page);
  await openProjectBytes(
    page,
    projectFile({ size: { x: 64, y: 8, z: 4 }, voxels, stepCount: 300 }),
    'longue.voxstudio',
  );
  await expectFooter(page, 'Étape 300 / 300 · 300 voxels');
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(300);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Aller au début' }).click();
  await expectFooter(page, 'Étape 1 / 300 · 1 voxel');
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await expectFooter(page, 'Étape 300 / 300');
});

test('F2.edge Ctrl+Z right after N undoes the voxel of the previous step and keeps the new empty step', async ({
  page,
}) => {
  // Documents the behavior of the version under test: steps are not part of the undo
  // history (see the header of the steps store). The step created by N stays, so the voxel
  // laid again afterwards belongs to step 2 and step 1 stays empty.
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await page.keyboard.press('Control+z');
  await expectFooter(page, 'Étape 2 / 2 · 0 voxel');
  await clickAndLeave(page, center, away);

  const { project } = await saveAndRead(page);
  expect(project.stepCount).toBe(2);
  expect(project.voxels.map((voxel) => voxel.step)).toEqual([2]);
});
