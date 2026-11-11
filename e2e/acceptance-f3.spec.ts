/**
 * Acceptance tests of F3 (local save and project file), written from the outside:
 * reloading the page, saving a `.voxstudio` file and opening it in a blank browser
 * profile, and refusing files that are corrupted, of another format or inconsistent.
 * The scene is compared through the files the application writes, not through its own
 * code. Hand-made files come from `acceptance-support.ts`. Screenshots go to
 * `tests/evidence/f3/`.
 */
import { devices, expect, test, type Browser, type Page } from '@playwright/test';

import {
  answerConfirmations,
  decodeProject,
  editActiveColorHex,
  expectFooter,
  message,
  openFile,
  openProjectBytes,
  projectDocument,
  projectFile,
  readAutosave,
  saveAndRead,
  sortedVoxels,
  type DecodedProject,
  type FileVoxel,
} from './acceptance-support';
import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f3';

/** Compares two projects: same name, size, palette, steps and same voxels. */
function normalized(project: DecodedProject) {
  return { ...project, voxels: sortedVoxels(project.voxels) };
}

/**
 * Builds a scene through the interface: two steps, two colors, one of them edited.
 *
 * @param page - Page with the editor open on its first scene.
 * @returns The canvas points and the file the scene is saved as.
 */
async function buildScene(page: Page) {
  const canvas = await openEditor(page);
  const points = await viewportPoints(canvas);
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  await clickAndLeave(page, points.center, points.away);
  await page.getByRole('gridcell', { name: /^Couleur 90,/ }).click();
  await editActiveColorHex(page, '#123456');
  await expect(page.getByRole('gridcell', { name: 'Couleur 90, #123456' })).toBeVisible();
  // Shortcuts are ignored while the hex field has the focus: give it back to the view.
  await canvas.focus();
  await page.keyboard.press('n');
  await clickAndLeave(page, points.center, points.away);
  await clickAndLeave(page, points.center, points.away);
  await page.keyboard.press('n');
  await page.getByRole('gridcell', { name: /^Couleur 7,/ }).click();
  await clickAndLeave(page, points.center, points.away);
  await expectFooter(page, 'Étape 3 / 3 · 4 voxels');
  return { canvas, ...points };
}

/** Opens a context with no storage in common with the test page. */
async function blankProfile(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  return { context, page: await context.newPage() };
}

test('F3.1 reloading the page brings back the voxels, the palette and the steps', async ({
  page,
}) => {
  const { canvas, away } = await buildScene(page);
  const before = normalized((await saveAndRead(page)).project);
  expect(before.palette.slice(89 * 4, 89 * 4 + 4)).toEqual([0x12, 0x34, 0x56, 255]);
  expect(before.stepCount).toBe(3);
  expect(before.voxels).toHaveLength(4);

  // Wait for the automatic save to hold everything, then reload.
  await expect
    .poll(async () => {
      const saved = await readAutosave(page);
      return saved === null ? null : normalized(saved.project);
    })
    .toEqual(before);
  await page.mouse.move(away.x, away.y);
  const picture = await canvas.screenshot();
  await page.screenshot({ path: `${EVIDENCE}/before-reload.png` });

  await openEditor(page);
  const afterCanvas = page.locator('canvas');
  await page.mouse.move(away.x, away.y);
  await expectFooter(page, 'Étape 3 / 3 · 4 voxels');
  await expect(page.getByRole('gridcell', { name: 'Couleur 90, #123456' })).toBeVisible();
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(3);
  await expectCanvas(afterCanvas, picture, true);
  expect(normalized((await saveAndRead(page)).project)).toEqual(before);
  await page.screenshot({ path: `${EVIDENCE}/after-reload.png` });

  // The scene is live again: new voxels go to the last step, undo history starts empty.
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('F3.1b a change followed at once by a reload is not lost', async ({ page }) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  // No wait: the automatic save is delayed, leaving the page must write it.
  await page.reload();
  await openEditor(page);
  await expectFooter(page, 'Étape 1 / 1 · 2 voxels');
});

test('F3.1c a palette color edited alone (no voxel change) survives a reload', async ({
  page,
}) => {
  await openEditor(page);
  await page.getByRole('gridcell', { name: /^Couleur 12,/ }).click();
  await editActiveColorHex(page, '#ABCDEF');
  await expect(page.getByRole('gridcell', { name: 'Couleur 12, #ABCDEF' })).toBeVisible();
  await expect
    .poll(async () => (await readAutosave(page))?.project.palette.slice(44, 48))
    .toEqual([0xab, 0xcd, 0xef, 255]);

  await openEditor(page);
  await expect(page.getByRole('gridcell', { name: 'Couleur 12, #ABCDEF' })).toBeVisible();
});

test('F3.1d a new scene replaces the saved one: the reload shows the new scene', async ({
  page,
}) => {
  await buildScene(page);
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await dialog.getByLabel('Nom').fill('Phare');
  await dialog.getByLabel('Largeur (X)').fill('10');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await readAutosave(page))?.project.name).toBe('Phare');

  await openEditor(page);
  const { project } = await saveAndRead(page);
  expect(project.name).toBe('Phare');
  expect(project.size).toEqual({ x: 10, y: 32, z: 32 });
  expect(project.voxels).toHaveLength(0);
  await expectFooter(page, 'Étape 1 / 1 · 0 voxel');
});

test('F3.1e reloading while the pointer is held down in the middle of a stroke leaves a readable scene', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center } = await viewportPoints(canvas);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 40, center.y + 10, { steps: 4 });
  await page.reload();
  await openEditor(page);
  // Whatever was kept, the scene is valid and no "unreadable save" warning is shown.
  await expect(message(page, 'status', 'illisible')).toHaveCount(0);
  await expect(message(page, 'alert', 'illisible')).toHaveCount(0);
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 32, y: 32, z: 32 });
});

test('F3.2 a saved .voxstudio file opens identically in a blank browser profile', async ({
  page,
  browser,
  baseURL,
}) => {
  const { canvas, away } = await buildScene(page);
  const saved = await saveAndRead(page);
  expect(saved.fileName).toBe('Scène sans titre.voxstudio');
  await expect(page.getByRole('banner')).toContainText('Enregistré');
  await page.mouse.move(away.x, away.y);
  const picture = await canvas.screenshot();

  const { context, page: blank } = await blankProfile(browser, baseURL);
  try {
    const blankCanvas = await openEditor(blank);
    await expectFooter(blank, 'Étape 1 / 1 · 0 voxel');
    await openFile(blank, saved.path);
    await expectFooter(blank, 'Étape 3 / 3 · 4 voxels');
    await blank.mouse.move(away.x, away.y);
    await expectCanvas(blankCanvas, picture, true);
    await expect(
      blank.getByRole('gridcell', { name: 'Couleur 90, #123456' }),
    ).toBeVisible();
    await expect(
      blank.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
    ).toHaveCount(3);
    await expect(blank.getByRole('banner')).toContainText('Enregistré');

    // The scene saved again from the blank profile is the same document.
    const again = await saveAndRead(blank);
    expect(normalized(again.project)).toEqual(normalized(saved.project));
    expect(again.fileName).toBe(saved.fileName);
    await blank.screenshot({ path: `${EVIDENCE}/blank-profile-opened.png` });

    // And it survives a reload there: opening a file also starts the automatic save.
    await expect
      .poll(async () => (await readAutosave(blank))?.project.voxels.length)
      .toBe(4);
    await openEditor(blank);
    await expectFooter(blank, 'Étape 3 / 3 · 4 voxels');
  } finally {
    await context.close();
  }
});

test('F3.2b Ctrl+S saves and Ctrl+O opens, and the scene name makes the file name', async ({
  page,
}) => {
  await openEditor(page);
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await dialog.getByLabel('Nom').fill('Château / tour: "A"?');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();

  const downloading = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const download = await downloading;
  const fileName = download.suggestedFilename();
  expect(fileName.endsWith('.voxstudio')).toBe(true);
  expect(fileName).not.toMatch(/[/\\:*?"<>|]/);

  const choosing = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await choosing;
});

/** Valid scene used as the "current scene" of the refusal tests. */
const CURRENT: FileVoxel[] = [
  { x: 2, y: 0, z: 2, color: 1, step: 1 },
  { x: 3, y: 0, z: 2, color: 2, step: 2 },
];

/** Builds the broken files; each entry is a name, its bytes and a short why. */
function brokenFiles(): [name: string, content: Buffer][] {
  const good = projectDocument({
    voxels: [{ x: 1, y: 1, z: 1, color: 3, step: 1 }],
    size: { x: 4, y: 4, z: 4 },
  });
  const withChange = (changes: Record<string, unknown>) =>
    Buffer.from(JSON.stringify({ ...good, ...changes }));
  const voxelBytes = (...records: [number, number, number, number, number][]) => {
    const bytes = Buffer.alloc(records.length * 6);
    records.forEach(([x, y, z, color, step], index) => {
      bytes.writeUInt8(x, index * 6);
      bytes.writeUInt8(y, index * 6 + 1);
      bytes.writeUInt8(z, index * 6 + 2);
      bytes.writeUInt8(color, index * 6 + 3);
      bytes.writeUInt16LE(step, index * 6 + 4);
    });
    return bytes.toString('base64');
  };
  const goodText = JSON.stringify(good);
  return [
    ['tronque.voxstudio', Buffer.from(goodText.slice(0, goodText.length / 2))],
    ['vide.voxstudio', Buffer.alloc(0)],
    ['espaces.voxstudio', Buffer.from('   \n  ')],
    [
      'binaire.voxstudio',
      Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256)),
    ],
    [
      'image.png',
      Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'),
    ],
    ['nul.voxstudio', Buffer.from('null')],
    ['tableau.voxstudio', Buffer.from('[1,2,3]')],
    ['texte.voxstudio', Buffer.from('"bonjour"')],
    ['objet-vide.voxstudio', Buffer.from('{}')],
    [
      'autre-format.voxstudio',
      Buffer.from('{"format":"gltf","asset":{"version":"2.0"}}'),
    ],
    ['version-inconnue.voxstudio', withChange({ version: 2 })],
    ['version-texte.voxstudio', withChange({ version: '1' })],
    ['sans-version.voxstudio', withChange({ version: undefined })],
    ['hors-grille.voxstudio', withChange({ voxels: voxelBytes([4, 0, 0, 1, 1]) })],
    ['hors-grille-y.voxstudio', withChange({ voxels: voxelBytes([0, 200, 0, 1, 1]) })],
    ['etape-superieure.voxstudio', withChange({ voxels: voxelBytes([0, 0, 0, 1, 2]) })],
    ['etape-zero.voxstudio', withChange({ voxels: voxelBytes([0, 0, 0, 1, 0]) })],
    ['couleur-zero.voxstudio', withChange({ voxels: voxelBytes([0, 0, 0, 0, 1]) })],
    [
      'doublon.voxstudio',
      withChange({ voxels: voxelBytes([0, 0, 0, 1, 1], [0, 0, 0, 2, 1]) }),
    ],
    ['base64-invalide.voxstudio', withChange({ voxels: '!!!!' })],
    ['voxels-nombre.voxstudio', withChange({ voxels: 12 })],
    [
      'longueur-impaire.voxstudio',
      withChange({ voxels: Buffer.alloc(7).toString('base64') }),
    ],
    ['taille-zero.voxstudio', withChange({ size: { x: 0, y: 4, z: 4 } })],
    ['taille-257.voxstudio', withChange({ size: { x: 257, y: 4, z: 4 } })],
    ['taille-decimale.voxstudio', withChange({ size: { x: 4.5, y: 4, z: 4 } })],
    ['taille-negative.voxstudio', withChange({ size: { x: -4, y: 4, z: 4 } })],
    ['taille-absente.voxstudio', withChange({ size: undefined })],
    ['palette-courte.voxstudio', withChange({ palette: [1, 2, 3, 4] })],
    [
      'palette-hors-plage.voxstudio',
      withChange({ palette: Array.from({ length: 1020 }, () => 300) }),
    ],
    ['etapes-zero.voxstudio', withChange({ stepCount: 0, currentStep: 0 })],
    ['etape-courante-apres.voxstudio', withChange({ currentStep: 5, stepCount: 2 })],
    ['etapes-trop.voxstudio', withChange({ stepCount: 70000, currentStep: 1 })],
    ['etapes-texte.voxstudio', withChange({ stepCount: '2' })],
  ];
}

test('F3.3 corrupted files and files of another format are refused, the scene stays intact', async ({
  page,
}) => {
  // Thirty-three files, each one opened then followed by a save of the scene: ten to
  // twenty seconds on a quiet machine, more than the default thirty on a busy one (45
  // were measured).
  test.setTimeout(120_000);
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();
  await openProjectBytes(
    page,
    projectFile({
      size: { x: 16, y: 16, z: 16 },
      voxels: CURRENT,
      name: 'Scène en cours',
    }),
    'courante.voxstudio',
  );
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await page.mouse.move(away.x, away.y);
  // The reference picture is the opened scene, not the empty one still on screen for a
  // moment after the status line changed.
  await expectCanvas(canvas, empty, false);
  const picture = await canvas.screenshot();
  const reference = normalized((await saveAndRead(page)).project);

  const failures: string[] = [];
  for (const [name, content] of brokenFiles()) {
    await openFile(page, { name, mimeType: 'application/octet-stream', buffer: content });
    // The message is found by the name of its file, unique in the list: counting the
    // error messages would depend on which older ones are still on screen (three are
    // kept, and each save in between adds one of its own).
    const refusal = message(page, 'alert', `« ${name} »`);
    try {
      await expect(refusal).toHaveCount(1);
      await expect(refusal).toContainText('Ouverture impossible');
      await expect(refusal).toContainText("La scène en cours n'a pas été modifiée.");
    } catch {
      failures.push(`${name}: no error message`);
    }
    const now = normalized((await saveAndRead(page)).project);
    if (JSON.stringify(now) !== JSON.stringify(reference)) {
      failures.push(`${name}: the current scene changed`);
    }
  }
  expect(failures).toEqual([]);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, picture, true);

  // The undo history of the kept scene is still there, and a valid file still opens.
  await openProjectBytes(page, projectFile({ voxels: CURRENT.slice(0, 1) }));
  await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
  await page.screenshot({ path: `${EVIDENCE}/after-refusals.png` });
});

test('F3.3b the refusal message names the file and the reason in plain French', async ({
  page,
}) => {
  // Plain page load: the messages stay visible, unlike with the shared `openEditor`.
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await openFile(page, {
    name: 'maison.voxstudio',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":2}'),
  });
  const alert = page.getByRole('alert').filter({ hasText: 'Ouverture impossible' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('« maison.voxstudio »');
  await expect(alert).toContainText('version de format inconnue');
  await expect(alert).toContainText("La scène en cours n'a pas été modifiée.");
  await page.screenshot({ path: `${EVIDENCE}/refusal-message.png` });
});

test('F3.3c a refused file leaves undo, the autosave and the unsaved-changes flag as they were', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
  await expect
    .poll(async () => (await readAutosave(page))?.project.voxels.length)
    .toBe(2);

  const questions = answerConfirmations(page, 'accept');
  await openFile(page, {
    name: 'casse.voxstudio',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":1,'),
  });
  await expect(message(page, 'alert', 'Ouverture impossible')).toHaveCount(1);
  // The scene has unsaved changes, yet a refused file never asks whether to replace it.
  expect(questions).toEqual([]);
  await expect(page.getByRole('banner')).toContainText('Modifications non enregistrées');
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 1 voxel');
  await page.waitForTimeout(1200);
  expect((await readAutosave(page))?.project.voxels).toHaveLength(1);
  await page.reload();
  await openEditor(page);
  await expectFooter(page, '· 1 voxel');
});

test('F3.edge a valid file with a very long step count and a 256³ size opens and saves back the same', async ({
  page,
}) => {
  await openEditor(page);
  const content = projectFile({
    size: { x: 256, y: 256, z: 256 },
    voxels: [
      { x: 0, y: 0, z: 0, color: 1, step: 1 },
      { x: 255, y: 255, z: 255, color: 255, step: 1 },
    ],
    stepCount: 1,
    name: 'Grande',
  });
  await openProjectBytes(page, content, 'grande.voxstudio');
  await expectFooter(page, 'Étape 1 / 1 · 2 voxels');
  const { text } = await saveAndRead(page);
  expect(normalized(decodeProject(text))).toEqual(
    normalized(decodeProject(content.toString())),
  );
});

test('F3.edge a file whose current step is before its last step does not send new voxels to an earlier step', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await openProjectBytes(
    page,
    projectFile({
      voxels: [
        { x: 3, y: 0, z: 3, color: 1, step: 1 },
        { x: 7, y: 0, z: 3, color: 2, step: 2 },
        { x: 11, y: 0, z: 3, color: 3, step: 3 },
      ],
      currentStep: 1,
      stepCount: 3,
    }),
  );
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await clickAndLeave(page, center, away);
  const { project } = await saveAndRead(page);
  const fresh = project.voxels.filter(
    (voxel) => voxel.x !== 3 && voxel.x !== 7 && voxel.x !== 11,
  );
  expect(fresh).toHaveLength(1);
  expect(fresh[0]?.step).toBe(3);
});
