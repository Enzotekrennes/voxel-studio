/**
 * Acceptance tests of F1 (scene and basic editing), written from the outside: the scene
 * content is read back from the `.voxstudio` file that "Enregistrer" downloads, not from
 * canvas screenshots alone, so a test fails when the voxels are wrong even if the picture
 * happens to look alike. Also covers the edge cases of the new scene dialog (1×1×1, 256
 * on an axis, refused sizes). Screenshots of the main screens go to `tests/evidence/f1/`.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  expectFooter,
  message,
  saveAndRead,
  sortedVoxels,
  type FileVoxel,
} from './acceptance-support';
import {
  countDistinctColors,
  openEditor,
  viewportPoints,
  clickAndLeave,
} from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f1';

/** Reads the voxels of the scene through a saved file. */
async function voxelsOf(page: Page): Promise<FileVoxel[]> {
  return sortedVoxels((await saveAndRead(page)).project.voxels);
}

/** Key of a voxel position, to compare scenes position by position. */
function key(voxel: FileVoxel): string {
  return `${String(voxel.x)},${String(voxel.y)},${String(voxel.z)}`;
}

/** The voxels of `after` that are not in `before`, by position. */
function added(before: readonly FileVoxel[], after: readonly FileVoxel[]): FileVoxel[] {
  const known = new Set(before.map(key));
  return after.filter((voxel) => !known.has(key(voxel)));
}

/** Whether two voxels share a face. */
function touch(a: FileVoxel, b: FileVoxel): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) === 1;
}

/** Opens the "Nouvelle scène" dialog from the keyboard. */
async function openNewSceneDialog(page: Page) {
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Fills the three axes of the dialog and submits it. */
async function createScene(
  page: Page,
  size: { x: string; y: string; z: string },
  name?: string,
): Promise<void> {
  const dialog = await openNewSceneDialog(page);
  if (name !== undefined) await dialog.getByLabel('Nom').fill(name);
  await dialog.getByLabel('Largeur (X)').fill(size.x);
  await dialog.getByLabel('Hauteur (Y)').fill(size.y);
  await dialog.getByLabel('Profondeur (Z)').fill(size.z);
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();
}

test('F1.1 a new 32×32×32 scene shows the grid and the table, and the camera orbits, zooms and pans', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);

  const dialog = await openNewSceneDialog(page);
  await expect(dialog.getByLabel('Largeur (X)')).toHaveValue('32');
  await expect(dialog.getByLabel('Hauteur (Y)')).toHaveValue('32');
  await expect(dialog.getByLabel('Profondeur (Z)')).toHaveValue('32');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    message(page, 'status', 'Nouvelle scène de 32 × 32 × 32 voxels.'),
  ).toHaveCount(1);

  // Grid and table: the picture is rich (backdrop gradient, table, grid lines), and
  // the scene file confirms the size and the default palette.
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 32, y: 32, z: 32 });
  expect(project.voxels).toHaveLength(0);
  expect(project.palette).toHaveLength(255 * 4);
  expect(project.palette.slice(0, 4)).toEqual([255, 255, 255, 255]);
  await page.mouse.move(away.x, away.y);
  await canvas.screenshot({ path: `${EVIDENCE}/new-scene-32.png` });

  const gestures: Record<string, () => Promise<void>> = {
    orbit: async () => {
      await page.mouse.move(center.x, center.y);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(center.x + 200, center.y + 40, { steps: 6 });
      await page.mouse.up({ button: 'right' });
    },
    pan: async () => {
      await page.mouse.move(center.x, center.y);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(center.x - 120, center.y + 60, { steps: 6 });
      await page.mouse.up({ button: 'middle' });
    },
    zoom: async () => {
      await page.mouse.move(center.x, center.y);
      await page.mouse.wheel(0, -400);
    },
  };
  for (const [name, gesture] of Object.entries(gestures)) {
    const before = await canvas.screenshot();
    await gesture();
    await page.mouse.move(away.x, away.y);
    await expect
      .poll(async () => (await canvas.screenshot()).equals(before), { message: name })
      .toBe(false);
  }
  await canvas.screenshot({ path: `${EVIDENCE}/camera-moved.png` });
});

test('F1.2 Ajouter lays a voxel of the active color on the aimed face, each time', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();

  const snapshots: FileVoxel[][] = [await voxelsOf(page)];
  expect(snapshots[0]).toHaveLength(0);
  for (let click = 1; click <= 4; click += 1) {
    await clickAndLeave(page, center, away);
    await expectFooter(page, `· ${String(click)} voxel`);
    snapshots.push(await voxelsOf(page));
  }

  // Every click added exactly one voxel, of the active color, step 1.
  const newVoxels: FileVoxel[] = [];
  for (let index = 1; index < snapshots.length; index += 1) {
    const fresh = added(snapshots[index - 1] ?? [], snapshots[index] ?? []);
    expect(fresh).toHaveLength(1);
    newVoxels.push(...fresh);
  }
  for (const voxel of newVoxels) {
    expect(voxel.color).toBe(40);
    expect(voxel.step).toBe(1);
  }
  // The first lands on the grid floor, the next ones on a face of an earlier voxel.
  expect(newVoxels[0]?.y).toBe(0);
  newVoxels.slice(1).forEach((voxel, index) => {
    expect(newVoxels.slice(0, index + 1).some((earlier) => touch(earlier, voxel))).toBe(
      true,
    );
  });

  // Another active color is used from the next click on.
  await page.getByRole('gridcell', { name: /^Couleur 90,/ }).click();
  await clickAndLeave(page, center, away);
  const last = added(snapshots.at(-1) ?? [], await voxelsOf(page));
  expect(last).toHaveLength(1);
  expect(last[0]?.color).toBe(90);
  await canvas.screenshot({ path: `${EVIDENCE}/five-voxels.png` });
});

test('F1.3 Supprimer removes the aimed voxel, then Peindre recolors another one', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  for (let click = 0; click < 3; click += 1) await clickAndLeave(page, center, away);
  const three = await voxelsOf(page);
  expect(three).toHaveLength(3);

  // The ray through the middle of the view hits the voxel laid last (see support.ts).
  await page.keyboard.press('e');
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 2 voxels');
  const afterRemove = await voxelsOf(page);
  expect(afterRemove).toHaveLength(2);
  const removed = three.filter(
    (voxel) => !afterRemove.some((v) => key(v) === key(voxel)),
  );
  expect(removed).toHaveLength(1);
  // What is left is untouched.
  for (const voxel of afterRemove) expect(voxel.color).toBe(40);

  await page.getByRole('gridcell', { name: /^Couleur 90,/ }).click();
  await page.keyboard.press('p');
  await clickAndLeave(page, center, away);
  const afterPaint = await voxelsOf(page);
  expect(afterPaint).toHaveLength(2);
  expect(afterPaint.map(key)).toEqual(afterRemove.map(key));
  expect(afterPaint.filter((voxel) => voxel.color === 90)).toHaveLength(1);
  expect(afterPaint.filter((voxel) => voxel.color === 40)).toHaveLength(1);
  // Steps are not touched by erasing and painting.
  for (const voxel of afterPaint) expect(voxel.step).toBe(1);
  await canvas.screenshot({ path: `${EVIDENCE}/after-remove-and-paint.png` });
});

test('F1.4 three actions are undone three times then redone three times, to the exact scene', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const states: FileVoxel[][] = [await voxelsOf(page)];

  // Three different actions: add, add, remove.
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  await clickAndLeave(page, center, away);
  states.push(await voxelsOf(page));
  await clickAndLeave(page, center, away);
  states.push(await voxelsOf(page));
  await page.keyboard.press('e');
  await clickAndLeave(page, center, away);
  states.push(await voxelsOf(page));
  expect(states.map((state) => state.length)).toEqual([0, 1, 2, 1]);

  const undo = page.getByRole('button', { name: 'Annuler' });
  const redo = page.getByRole('button', { name: 'Rétablir' });
  await expect(redo).toHaveAttribute('aria-disabled', 'true');

  // Undo: once with each of the three ways (keyboard, button, keyboard).
  await page.keyboard.press('Control+z');
  expect(await voxelsOf(page)).toEqual(states[2]);
  await undo.click();
  expect(await voxelsOf(page)).toEqual(states[1]);
  await page.keyboard.press('Control+z');
  expect(await voxelsOf(page)).toEqual(states[0]);
  await expect(undo).toHaveAttribute('aria-disabled', 'true');
  // One more undo on an empty history is harmless.
  await page.keyboard.press('Control+z');
  expect(await voxelsOf(page)).toEqual(states[0]);

  // Redo: Ctrl+Y, Ctrl+Shift+Z, then the button.
  await page.keyboard.press('Control+y');
  expect(await voxelsOf(page)).toEqual(states[1]);
  await page.keyboard.press('Control+Shift+z');
  expect(await voxelsOf(page)).toEqual(states[2]);
  await redo.click();
  expect(await voxelsOf(page)).toEqual(states[3]);
  await expect(redo).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Control+y');
  expect(await voxelsOf(page)).toEqual(states[3]);

  // A new action after an undo drops the redo history.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('a');
  await clickAndLeave(page, center, away);
  await expect(redo).toHaveAttribute('aria-disabled', 'true');
});

test('F1.5 a size of 0 or 300 shows an error and no scene is created', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');

  const dialog = await openNewSceneDialog(page);
  const create = dialog.getByRole('button', { name: 'Créer la scène' });
  const cases: [axis: string, value: string, error: string][] = [
    ['Largeur (X)', '0', 'Entre 1 et 256.'],
    ['Largeur (X)', '300', 'Entre 1 et 256.'],
    ['Hauteur (Y)', '0', 'Entre 1 et 256.'],
    ['Hauteur (Y)', '300', 'Entre 1 et 256.'],
    ['Profondeur (Z)', '0', 'Entre 1 et 256.'],
    ['Profondeur (Z)', '300', 'Entre 1 et 256.'],
    ['Largeur (X)', '257', 'Entre 1 et 256.'],
    ['Largeur (X)', '-5', 'Entre 1 et 256.'],
    ['Largeur (X)', '1e2', 'Saisissez un nombre entier.'],
    ['Largeur (X)', '', 'Saisissez une taille.'],
  ];
  for (const [axis, value, error] of cases) {
    const field = dialog.getByLabel(axis);
    await field.fill(value);
    await expect(dialog.getByText(error)).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(create).toHaveAttribute('aria-disabled', 'true');
    await create.click({ force: true });
    await field.press('Enter');
    await expect(dialog).toBeVisible();
    await field.fill('32');
  }
  await dialog.getByLabel('Largeur (X)').fill('300');
  await dialog.screenshot({ path: `${EVIDENCE}/dialog-error-300.png` });
  await expect(message(page, 'status', 'Nouvelle scène de')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toBeHidden();
  // Nothing was created: the voxel is still there, in a 32³ scene.
  await expectFooter(page, '· 1 voxel');
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 32, y: 32, z: 32 });
  expect(project.voxels).toHaveLength(1);
});

test('F1.edge a 1×1×1 scene takes one voxel and refuses to grow past its border', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await createScene(page, { x: '1', y: '1', z: '1' });
  await expectFooter(page, '· 0 voxel');

  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 1, y: 1, z: 1 });
  expect(project.voxels).toEqual([{ x: 0, y: 0, z: 0, color: 1, step: 1 }]);
  await canvas.screenshot({ path: `${EVIDENCE}/scene-1x1x1.png` });
});

test('F1.edge 256 on one axis is accepted, 257 is refused', async ({ page }) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);

  await createScene(page, { x: '256', y: '256', z: '256' });
  await expect(
    message(page, 'status', 'Nouvelle scène de 256 × 256 × 256 voxels.'),
  ).toHaveCount(1);
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');
  let project = (await saveAndRead(page)).project;
  expect(project.size).toEqual({ x: 256, y: 256, z: 256 });
  expect(project.voxels).toHaveLength(1);
  await canvas.screenshot({ path: `${EVIDENCE}/scene-256-cube.png` });

  await createScene(page, { x: '256', y: '1', z: '1' }, 'Ruban');
  await clickAndLeave(page, center, away);
  project = (await saveAndRead(page)).project;
  expect(project.size).toEqual({ x: 256, y: 1, z: 1 });
  expect(project.name).toBe('Ruban');

  const dialog = await openNewSceneDialog(page);
  await dialog.getByLabel('Profondeur (Z)').fill('257');
  await expect(dialog.getByText('Entre 1 et 256.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Créer la scène' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('F1.edge a scene name with special characters and a very long name', async ({
  page,
}) => {
  await openEditor(page);
  const dialog = await openNewSceneDialog(page);
  const nameField = dialog.getByLabel('Nom');
  await nameField.fill(`<img src=x onerror=alert(1)> ${'é'.repeat(300)}`);
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();

  const { fileName, project } = await saveAndRead(page);
  expect(fileName.endsWith('.voxstudio')).toBe(true);
  // No markup was injected into the page by the name.
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  expect(project.name?.startsWith('<img src=x')).toBe(true);
});

test('F1.edge the editor at 1440 px, the message under 1024 px, and back without losing the scene', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 2 voxels');

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('banner')).toContainText('Exporter');
  await page.screenshot({ path: `${EVIDENCE}/editor-1440.png` });

  for (const width of [375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(
      page.getByText('Voxel Studio se manipule à la souris et au clavier'),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${EVIDENCE}/narrow-${String(width)}.png` });
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await expectFooter(page, '· 2 voxels');
  await expect
    .poll(() => countDistinctColors(page, page.locator('canvas')))
    .toBeGreaterThan(200);
});

test('F1.edge the viewport has the focus at start, the skip link is reachable backwards, and the tools work from the keyboard', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeFocused();
  // Shift+Tab walks back through the top bar and the tools to the skip link.
  const skipLink = page.getByRole('link', { name: 'Aller au viewport' });
  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press('Shift+Tab');
    if (await skipLink.evaluate((link) => link === document.activeElement)) break;
  }
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('canvas')).toBeFocused();

  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: 'Supprimer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Peindre' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('a');
  await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
