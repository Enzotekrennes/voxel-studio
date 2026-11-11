/**
 * Acceptance tests of F2 (steps and replay timeline), written from the outside. Which
 * step a voxel carries is read back from the `.voxstudio` file that "Enregistrer"
 * downloads; what the replay shows is checked against canvas screenshots of reference
 * scenes opened from hand-made files (a scene viewed up to step 2 must look exactly like
 * a scene that has only steps 1 and 2). The replay itself (F2.3) is played on a clock
 * driven by the test, so that each step stays on screen for as long as its picture takes
 * to compare, however busy the machine is; real time is left to F2.3b. Opening another
 * file during a replay is tested with both answers to the confirmation asked over an
 * unsaved scene: accepted, the scene is replaced; declined, the scene, the replay and
 * the edit lock stay as they were. Screenshots go to `tests/evidence/f2/`.
 */
import { mkdir, writeFile } from 'node:fs/promises';

import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  answerConfirmations,
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  readAutosave,
  saveAndRead,
  sortedVoxels,
  type FileVoxel,
} from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints, type PagePoint } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f2';

/**
 * Time a step stays on screen during the replay at normal speed, in milliseconds: the
 * pace of the Blender animation the export feeds (12 frames per step at 24 per second).
 */
const STEP_DURATION_MS = 500;

/**
 * Time given to the page to draw after a change, in milliseconds of its own clock: more
 * than one frame of the view (16 ms), much less than a step of the replay.
 */
const DRAW_MS = 50;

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

/**
 * Sixty voxels on sixty steps, in rows along one edge of a 16³ grid, away from the middle
 * of the view where the tests click. At half speed their replay lasts a minute: a test
 * can act while it plays without racing its last step, however slow the machine is.
 */
const SIXTY_STEPS: FileVoxel[] = Array.from({ length: 60 }, (_, index) => ({
  x: index % 16,
  y: 0,
  z: 12 + Math.floor(index / 16),
  color: 1,
  step: index + 1,
}));

/** Screenshot of the canvas with the pointer away from the scene. */
async function shot(page: Page, canvas: Locator, away: PagePoint): Promise<Buffer> {
  await page.mouse.move(away.x, away.y);
  return canvas.screenshot();
}

/** Waits for the canvas to settle on one of the reference pictures. */
async function expectShows(canvas: Locator, reference: Buffer, same = true) {
  await expect.poll(async () => (await canvas.screenshot()).equals(reference)).toBe(same);
}

/**
 * Keeps, next to the other proofs, a picture the view was just found to show: the bytes
 * compared equal, so the reference is written instead of capturing the view again.
 */
async function keepShownPicture(name: string, picture: Buffer): Promise<void> {
  await mkdir(EVIDENCE, { recursive: true });
  await writeFile(`${EVIDENCE}/${name}`, picture);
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

/**
 * Stops the time of the page: from now on the timers it starts and the frames it draws
 * only run when the test advances the clock with `page.clock.runFor`. Timers started
 * earlier (messages on their way out) stay on real time.
 */
async function holdTime(page: Page): Promise<void> {
  const now = Date.now();
  await page.clock.install({ time: now });
  // The clock can only be paused at a moment still ahead of it when the call arrives:
  // a minute leaves room for any delay between this process and the page.
  await page.clock.pauseAt(now + 60_000);
}

/** What the application asks before a file replaces a scene not saved in a file. */
function replacementQuestion(fileName: string): string {
  return `La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « ${fileName} » ?`;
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
  // A dozen pictures of the view are compared: five seconds on a quiet machine, up to
  // twenty-three were measured with sixteen copies of the test running at once.
  test.setTimeout(60_000);
  // References: the same scene limited to its first steps, opened from a file. Each
  // picture is taken once the scene is announced and the view no longer shows the
  // previous one.
  const { canvas, away } = await openScene(page, threeStepsFile());
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  const full = await shot(page, canvas, away);
  await openProjectBytes(page, threeStepsFile(2));
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await expectShows(canvas, full, false);
  const second = await shot(page, canvas, away);
  await openProjectBytes(page, threeStepsFile(1));
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  await expectShows(canvas, second, false);
  const first = await shot(page, canvas, away);
  expect(first.equals(full)).toBe(false);
  await openProjectBytes(page, threeStepsFile());
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expectShows(canvas, full);

  const play = page.getByRole('button', { name: 'Lire' });
  const pause = page.getByRole('button', { name: 'Pause' });
  const addTool = page.getByRole('button', { name: 'Ajouter' });
  await recordShownSteps(page);
  // From here the replay only advances when the test moves the clock of the page: a
  // step that lasts half a second cannot go by while a picture is being compared.
  await holdTime(page);

  // Playing from the last step starts over from the first one, alone on screen.
  await play.click();
  await page.mouse.move(away.x, away.y);
  await page.clock.runFor(DRAW_MS);
  await expect(pause).toBeVisible();
  await expectFooter(page, 'Étape 1 / 3 · 1 voxel · Lecture en cours');
  await expect(addTool).toHaveAttribute('aria-disabled', 'true');
  await expectShows(canvas, first);
  await keepShownPicture('replay-step-1.png', first);

  // Just before the step is over, nothing has moved yet.
  await page.clock.runFor(STEP_DURATION_MS - 2 * DRAW_MS);
  await expectFooter(page, 'Étape 1 / 3 · 1 voxel · Lecture en cours');
  await expectShows(canvas, first);

  // One step later, the second voxel has joined the first.
  await page.clock.runFor(2 * DRAW_MS);
  await expectFooter(page, 'Étape 2 / 3 · 2 voxels · Lecture en cours');
  await expect(pause).toBeVisible();
  await expectShows(canvas, second);
  await keepShownPicture('replay-step-2.png', second);

  // One more step: the last one, where the replay stops by itself and editing is back.
  await page.clock.runFor(STEP_DURATION_MS);
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expect(play).toBeVisible();
  await expectShows(canvas, full);
  await keepShownPicture('replay-step-3.png', full);
  await expect(addTool).not.toHaveAttribute('aria-disabled');

  // Nothing follows the last step, and the strip announced each step once, in order.
  await page.clock.runFor(2 * STEP_DURATION_MS);
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await expect(play).toBeVisible();
  expect(await shownSteps(page)).toEqual([1, 2, 3]);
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
  // Reload during the replay, but only once the automatic save holds the opened file:
  // that save is what the reload brings back.
  await expect
    .poll(async () => sortedVoxels((await readAutosave(page))?.project.voxels ?? []))
    .toEqual(sortedVoxels(THREE_STEPS));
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
  const questions = answerConfirmations(page, 'accept');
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
  // The scene replaced came from a file and a replay changes nothing: no question asked.
  expect(questions).toEqual([]);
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

  // Same while parked on an earlier step (replay paused there). The voxel just laid is in
  // no file: this time the application asks before replacing the scene, and is told yes.
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await expectFooter(page, 'Relecture, édition bloquée');
  await openProjectBytes(page, threeStepsFile(), 'trois.voxstudio');
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  expect(questions).toEqual([replacementQuestion('trois.voxstudio')]);
  await expect(page.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
    'aria-disabled',
  );
});

test('F2.edge declining to replace an unsaved scene during a replay keeps the scene, the replay and the edit lock', async ({
  page,
}) => {
  const questions = answerConfirmations(page, 'dismiss');
  const { canvas, center, away } = await openScene(
    page,
    projectFile({ size: { x: 16, y: 16, z: 16 }, voxels: SIXTY_STEPS }),
  );
  await expectFooter(page, 'Étape 60 / 60 · 60 voxels');
  const banner = page.getByRole('banner');
  const strip = page.getByRole('listbox', { name: 'Étapes' });
  const openButton = page.getByRole('button', { name: 'Ouvrir' });
  const addTool = page.getByRole('button', { name: 'Ajouter' });

  // One more step with one voxel: a change that no file holds.
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 61 / 61 · 61 voxels');
  await expect(banner).toContainText('Modifications non enregistrées');
  const other = projectFile({
    name: 'Autre scène',
    size: { x: 8, y: 8, z: 8 },
    voxels: [
      { x: 1, y: 0, z: 1, color: 5, step: 1 },
      { x: 2, y: 0, z: 1, color: 5, step: 2 },
    ],
  });
  const question = replacementQuestion('autre.voxstudio');

  // While playing, at half speed: the replay lasts a minute, the answer comes during it.
  await page.getByLabel('Vitesse de lecture').selectOption({ label: '0,5×' });
  await recordShownSteps(page);
  await page.getByRole('button', { name: 'Lire' }).click();
  await expectFooter(page, 'Lecture en cours');
  await openProjectBytes(page, other, 'autre.voxstudio');
  await expect.poll(() => questions).toEqual([question]);
  await expect(openButton).toBeEnabled();
  // The replay is still playing and locking the tools, on the scene that was there, with
  // no error message...
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(addTool).toHaveAttribute('aria-disabled', 'true');
  await expect(banner).toContainText('Fichier de test');
  await expect(strip.getByRole('option')).toHaveCount(61);
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
  // ...and it goes on: more steps show up, each one once and in order from the first.
  // A step lasts one second at half speed; the wait leaves room for a busy machine.
  const shownAtAnswer = (await shownSteps(page)).length;
  await expect
    .poll(async () => (await shownSteps(page)).length, { timeout: 15_000 })
    .toBeGreaterThan(shownAtAnswer);
  const shown = await shownSteps(page);
  expect(shown).toEqual(shown.map((_, index) => index + 1));
  // Stopping it shows the whole scene again and frees the tools.
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await expectFooter(page, 'Étape 61 / 61 · 61 voxels');
  await expect(addTool).not.toHaveAttribute('aria-disabled');
  const full = await shot(page, canvas, away);

  // Same while parked on an earlier step, where editing is locked.
  const parkedStatus = 'Étape 2 / 61 · 2 voxels · Relecture, édition bloquée';
  await page.getByRole('option', { name: /^Étape 2,/ }).click();
  await page.mouse.move(away.x, away.y);
  await expectFooter(page, parkedStatus);
  await expectShows(canvas, full, false);
  const parked = await canvas.screenshot();
  await openProjectBytes(page, other, 'autre.voxstudio');
  await expect.poll(() => questions).toEqual([question, question]);
  await expect(openButton).toBeEnabled();
  await page.mouse.move(away.x, away.y);
  await expectFooter(page, parkedStatus);
  await expect(strip.getByRole('option', { name: /^Étape 2,/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expectShows(canvas, parked);
  await expect(page.getByRole('alert', { includeHidden: true })).toHaveCount(0);
  await expect(banner).toContainText('Fichier de test');
  await expect(banner).toContainText('Modifications non enregistrées');
  await page.screenshot({ path: `${EVIDENCE}/replacement-declined.png` });

  // The lock still holds: the tools are disabled and a click lays nothing.
  await expect(addTool).toHaveAttribute('aria-disabled', 'true');
  await clickAndLeave(page, center, away);
  await expect(
    message(page, 'status', 'Revenez à la dernière étape pour modifier la scène.'),
  ).toHaveCount(1);
  await expectShows(canvas, parked);

  // Back on the last step, the file saved is the scene as it was before the two answers:
  // the sixty voxels of the file opened first, and the one laid on step 61.
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await expectFooter(page, 'Étape 61 / 61 · 61 voxels');
  const { project } = await saveAndRead(page);
  expect(project.name).toBe('Fichier de test');
  expect(project.stepCount).toBe(61);
  expect(sortedVoxels(project.voxels.filter((voxel) => voxel.step <= 60))).toEqual(
    sortedVoxels(SIXTY_STEPS),
  );
  expect(project.voxels.filter((voxel) => voxel.step === 61)).toHaveLength(1);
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
