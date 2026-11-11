/**
 * Acceptance tests of F8 (Box, Fill and Symmetry), written from the outside. Scenes are
 * prepared by opening hand-made `.voxstudio` files (see `acceptance-support.ts`), the
 * tools are used with the mouse on the 3D view and with the keyboard, and the result is
 * read in the `.voxstudio` file the application saves, voxel by voxel, never through
 * the code of the application. To aim at a given cell with the mouse, the tests compute
 * where the camera of a new scene sees it (see {@link Rig.pointOf}); a test that aimed
 * wrong would not find the expected voxels in the saved file. Screenshots go to
 * `tests/evidence/f8/`.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  readAutosave,
  saveAndRead,
  sortedVoxels,
  type FileVoxel,
  type ProjectFileOptions,
} from './acceptance-support';
import { openEditor, type PagePoint } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f8';

/** A position in the grid of the scene. */
interface Cell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Vertical field of view of the camera, in degrees (`render-config.ts`). */
const CAMERA_FOV_DEGREES = 45;
/** Distance of a new scene's camera to the middle of the grid, in largest grid sides. */
const CAMERA_START_DISTANCE_FACTOR = 1.6;
/** Direction of a new scene's camera around the vertical axis, in degrees. */
const CAMERA_START_AZIMUTH_DEGREES = 35;
/** Elevation of a new scene's camera above the horizon, in degrees. */
const CAMERA_START_ELEVATION_DEGREES = 30;
/** Height of the point the camera looks at, in grid heights. */
const CAMERA_TARGET_HEIGHT_FACTOR = 0.25;

/** What a test needs to point at the 3D view of a scene it opened. */
interface Rig {
  readonly page: Page;
  readonly canvas: Locator;
  /** Size of the grid in voxels. */
  readonly size: Cell;
  /** Where the pointer rests between two gestures: over the backdrop, off the grid. */
  readonly away: PagePoint;
  /**
   * Finds where a point of the grid is drawn on the page, for the camera a scene has
   * when it opens (nothing has moved it yet).
   *
   * @param point - Point in voxel units: a cell `(x, y, z)` spans `[x, x + 1]` and so on.
   * @returns The pixel of the page.
   */
  pointOf(point: { x: number; y: number; z: number }): PagePoint;
  /** Pixel of the middle of the ground square under cell column `(x, z)`. */
  ground(x: number, z: number): PagePoint;
  /** Pixel of the middle of the top face of the voxel `(x, y, z)`. */
  top(x: number, y: number, z: number): PagePoint;
  /** Whether a pixel of the page is over the 3D view. */
  inside(point: PagePoint): boolean;
}

/**
 * Opens the editor on a scene made of a hand-made project file.
 *
 * @param page - Page of the test.
 * @param options - Content of the project; a 16 × 16 × 16 empty scene by default.
 * @returns The helpers to aim at that scene, with the viewport waiting for the file.
 */
async function openScene(page: Page, options: ProjectFileOptions = {}): Promise<Rig> {
  const canvas = await openEditor(page);
  await openProjectBytes(page, projectFile(options));
  const voxelCount = options.voxels?.length ?? 0;
  await expectFooter(page, `· ${voxelsText(voxelCount)}`);
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  const size = options.size ?? { x: 16, y: 16, z: 16 };
  const largestSide = Math.max(size.x, size.y, size.z);
  const azimuth = (CAMERA_START_AZIMUTH_DEGREES * Math.PI) / 180;
  const elevation = (CAMERA_START_ELEVATION_DEGREES * Math.PI) / 180;
  const distance = largestSide * CAMERA_START_DISTANCE_FACTOR;
  const target = {
    x: size.x / 2,
    y: size.y * CAMERA_TARGET_HEIGHT_FACTOR,
    z: size.z / 2,
  };
  const eye = {
    x: target.x + distance * Math.sin(azimuth) * Math.cos(elevation),
    y: target.y + distance * Math.sin(elevation),
    z: target.z + distance * Math.cos(azimuth) * Math.cos(elevation),
  };
  const forward = normalized(subtract(target, eye));
  const right = normalized(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const halfHeight = Math.tan((CAMERA_FOV_DEGREES * Math.PI) / 360);
  const aspect = box.width / box.height;

  const pointOf = (point: Cell): PagePoint => {
    const offset = subtract(point, eye);
    const depth = dot(offset, forward);
    const ndcX = dot(offset, right) / (depth * halfHeight * aspect);
    const ndcY = dot(offset, up) / (depth * halfHeight);
    return {
      x: box.x + ((ndcX + 1) / 2) * box.width,
      y: box.y + ((1 - ndcY) / 2) * box.height,
    };
  };
  const inside = (point: PagePoint): boolean =>
    point.x > box.x &&
    point.x < box.x + box.width &&
    point.y > box.y &&
    point.y < box.y + box.height;
  /** Refuses to aim at a pixel that is not on the 3D view: the test is badly set up. */
  const visible = (point: PagePoint): PagePoint => {
    if (!inside(point)) {
      throw new Error(
        `The point (${String(Math.round(point.x))}, ${String(Math.round(point.y))}) is not over the 3D view.`,
      );
    }
    return point;
  };
  return {
    page,
    canvas,
    size: { x: size.x, y: size.y, z: size.z },
    away: { x: box.x + 24, y: box.y + 24 },
    pointOf,
    ground: (x, z) => visible(pointOf({ x: x + 0.5, y: 0, z: z + 0.5 })),
    top: (x, y, z) => visible(pointOf({ x: x + 0.5, y: y + 1, z: z + 0.5 })),
    inside,
  };
}

/** Difference of two vectors. */
function subtract(a: Cell, b: Cell): Cell {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

/** Dot product of two vectors. */
function dot(a: Cell, b: Cell): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Cross product of two vectors. */
function cross(a: Cell, b: Cell): Cell {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** The vector of length one pointing the same way. */
function normalized(a: Cell): Cell {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}

/**
 * Words a voxel count as the status line of the timeline does.
 *
 * @param count - Number of voxels.
 * @returns `0 voxel`, `1 voxel`, `12 voxels`.
 */
function voxelsText(count: number): string {
  return `${String(count)} ${count > 1 ? 'voxels' : 'voxel'}`;
}

/**
 * Presses the left button at a point, then moves to another one without releasing.
 *
 * @param page - Page of the test.
 * @param from - Where the drag starts.
 * @param to - Where the pointer stops; `from` itself for a click that has not ended.
 */
async function pressAndDragTo(page: Page, from: PagePoint, to: PagePoint): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Several moves, as a hand would make: each one updates the far corner.
  await page.mouse.move(to.x, to.y, { steps: 6 });
}

/**
 * Drags with the left button from one point to another, releases, and leaves the pointer
 * over the backdrop.
 *
 * @param rig - The scene.
 * @param from - Where the drag starts.
 * @param to - Where it ends.
 */
async function drag(rig: Rig, from: PagePoint, to: PagePoint): Promise<void> {
  await pressAndDragTo(rig.page, from, to);
  await rig.page.mouse.up();
  await rig.page.mouse.move(rig.away.x, rig.away.y);
}

/**
 * Clicks at a point with the left button and leaves the pointer over the backdrop.
 *
 * @param rig - The scene.
 * @param at - Where to click.
 */
async function click(rig: Rig, at: PagePoint): Promise<void> {
  await rig.page.mouse.move(at.x, at.y);
  await rig.page.mouse.down();
  await rig.page.mouse.up();
  await rig.page.mouse.move(rig.away.x, rig.away.y);
}

/**
 * Picks a color of the palette by its number.
 *
 * @param page - Page of the test.
 * @param index - Color index, 1 to 255.
 */
async function pickColor(page: Page, index: number): Promise<void> {
  await page
    .getByRole('gridcell', { name: new RegExp(`^Couleur ${String(index)},`) })
    .click();
  // The shortcuts are for the view: give the focus back to it.
  await page.locator('canvas').focus();
}

/**
 * Reads the voxels of the scene in the file the application saves.
 *
 * @param page - Page of the test.
 * @returns The voxels, sorted, with the saved project.
 */
async function sceneVoxels(page: Page): Promise<FileVoxel[]> {
  return sortedVoxels((await saveAndRead(page)).project.voxels);
}

/**
 * Lists the voxels of a solid block.
 *
 * @param min - Corner with the smallest coordinates.
 * @param max - Opposite corner, included.
 * @param color - Color index of every voxel.
 * @param step - Step of every voxel.
 * @returns One voxel per cell of the block.
 */
function block(min: Cell, max: Cell, color: number, step: number): FileVoxel[] {
  const voxels: FileVoxel[] = [];
  for (let x = min.x; x <= max.x; x += 1) {
    for (let y = min.y; y <= max.y; y += 1) {
      for (let z = min.z; z <= max.z; z += 1) voxels.push({ x, y, z, color, step });
    }
  }
  return voxels;
}

/**
 * Merges lists of voxels into one sorted list, a later list winning for a cell given
 * twice.
 *
 * @param lists - Voxel lists, in order.
 * @returns The sorted union.
 */
function union(...lists: readonly (readonly FileVoxel[])[]): FileVoxel[] {
  const cells = new Map<string, FileVoxel>();
  for (const voxel of lists.flat())
    cells.set(`${String(voxel.x)},${String(voxel.y)},${String(voxel.z)}`, voxel);
  return sortedVoxels([...cells.values()]);
}

/**
 * Tells the undo and redo buttons apart by their `aria-disabled` state.
 *
 * @param page - Page of the test.
 * @param undo - Whether undo should be available.
 * @param redo - Whether redo should be available.
 */
async function expectHistory(page: Page, undo: boolean, redo: boolean): Promise<void> {
  for (const [name, available] of [
    ['Annuler', undo],
    ['Rétablir', redo],
  ] as const) {
    const button = page.getByRole('button', { name });
    if (available) await expect(button).not.toHaveAttribute('aria-disabled', 'true');
    else await expect(button).toHaveAttribute('aria-disabled', 'true');
  }
}

/** Two voxels far from the boxes of the tests, one in step 1 and one in step 2. */
const TWO_STEPS: readonly FileVoxel[] = [
  { x: 0, y: 0, z: 15, color: 3, step: 1 },
  { x: 15, y: 0, z: 0, color: 4, step: 2 },
];

test('F8.1 Box: a drag between two corners creates a full block at the current step, undone in one go', async ({
  page,
}) => {
  const rig = await openScene(page, { voxels: TWO_STEPS });
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await pickColor(page, 40);
  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Boîte' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Corner cells (4, 2) and (9, 6) of the ground: a block of 6 × 1 × 5.
  await pressAndDragTo(page, rig.ground(4, 2), rig.ground(9, 6));
  await expect(page.getByTestId('box-size')).toHaveText('6 × 1 × 5');
  // Nothing is written before the release.
  await expectFooter(page, '· 2 voxels');
  await page.screenshot({ path: `${EVIDENCE}/box-preview.png` });
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  await expect(page.getByTestId('box-size')).toHaveCount(0);

  const expected = union(
    TWO_STEPS,
    block({ x: 4, y: 0, z: 2 }, { x: 9, y: 0, z: 6 }, 40, 2),
  );
  await expectFooter(page, 'Étape 2 / 2 · 32 voxels');
  expect(await sceneVoxels(page)).toEqual(expected);
  await page.screenshot({ path: `${EVIDENCE}/box-created.png` });

  // One undo removes the whole block; one redo brings it back.
  await expectHistory(page, true, false);
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 2 voxels');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(TWO_STEPS));
  await expectHistory(page, false, true);
  await page.keyboard.press('Control+y');
  await expectFooter(page, '· 32 voxels');
  expect(await sceneVoxels(page)).toEqual(expected);
});

test('F8.1b Box: the far corner can be raised on a voxel to give the block its height, without overwriting', async ({
  page,
}) => {
  // A pillar of four voxels, with a different color and step from the box.
  const pillar = block({ x: 3, y: 0, z: 3 }, { x: 3, y: 3, z: 3 }, 7, 1);
  const rig = await openScene(page, { voxels: pillar, stepCount: 2, currentStep: 2 });
  await pickColor(page, 40);
  await page.keyboard.press('b');

  // From the ground cell (9, 8) to the cell above the top of the pillar (3, 4, 3).
  await pressAndDragTo(page, rig.ground(9, 8), rig.top(3, 3, 3));
  await expect(page.getByTestId('box-size')).toHaveText('7 × 5 × 6');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);

  const created = block({ x: 3, y: 0, z: 3 }, { x: 9, y: 4, z: 8 }, 40, 2);
  // The cells of the pillar keep their color and their step: Box only adds.
  expect(await sceneVoxels(page)).toEqual(union(created, pillar));
  await expectFooter(page, `· ${voxelsText(7 * 5 * 6)}`);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(pillar));
});

test('F8.1c Box: a click without drag creates a single voxel', async ({ page }) => {
  const rig = await openScene(page);
  await page.keyboard.press('b');
  await page.mouse.move(rig.ground(6, 6).x, rig.ground(6, 6).y);
  await page.mouse.down();
  await expect(page.getByTestId('box-size')).toHaveText('1 × 1 × 1');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  expect(await sceneVoxels(page)).toEqual([{ x: 6, y: 0, z: 6, color: 1, step: 1 }]);
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 0 voxel');
});

test('F8.2 Box: Escape drops the box being dragged, nothing is created, a new box works after', async ({
  page,
}) => {
  const rig = await openScene(page);
  await page.keyboard.press('b');
  await pressAndDragTo(page, rig.ground(3, 3), rig.ground(8, 7));
  await expect(page.getByTestId('box-size')).toHaveText('6 × 1 × 5');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('box-size')).toHaveCount(0);
  // The button is still down: moving on and releasing creates nothing.
  const further = rig.ground(11, 11);
  await page.mouse.move(further.x, further.y, { steps: 4 });
  await expect(page.getByTestId('box-size')).toHaveCount(0);
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  await expectFooter(page, '· 0 voxel');
  await expectHistory(page, false, false);
  expect(await sceneVoxels(page)).toEqual([]);

  // Escape with nothing being dragged does nothing, and the tool stays Box.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Boîte' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await drag(rig, rig.ground(2, 2), rig.ground(3, 3));
  expect(await sceneVoxels(page)).toEqual(
    block({ x: 2, y: 0, z: 2 }, { x: 3, y: 0, z: 3 }, 1, 1),
  );
  await expectHistory(page, true, false);
});

test('F8.3 Box: a block that goes past the grid keeps the part inside it, without error', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => {
    if (entry.type() === 'error') errors.push(entry.text());
  });
  const rig = await openScene(page);
  await page.keyboard.press('b');

  // Past the right edge of the grid (x over 15): the ground outside the footprint.
  await pressAndDragTo(page, rig.ground(9, 5), rig.ground(19, 8));
  await expect(page.getByTestId('box-size')).toHaveText('7 × 1 × 4');
  await page.screenshot({ path: `${EVIDENCE}/box-past-the-edge.png` });
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  const right = block({ x: 9, y: 0, z: 5 }, { x: 15, y: 0, z: 8 }, 1, 1);
  expect(await sceneVoxels(page)).toEqual(right);
  await expect(message(page, 'alert', '')).toHaveCount(0);

  // Past the back edges (negative x and z), from the other end.
  await drag(rig, rig.ground(4, 3), rig.ground(-3, -2));
  expect(await sceneVoxels(page)).toEqual(
    union(right, block({ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 3 }, 1, 1)),
  );
  await expectFooter(page, '· 48 voxels');
  // Each box is one command.
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 28 voxels');
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 0 voxel');
  expect(errors).toEqual([]);
});

test('F8.3b Box: a block raised past the top of the grid is cut at the top', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // A pillar as high as the grid (8): the cell above its top lies outside the grid.
  const pillar = block({ x: 2, y: 0, z: 2 }, { x: 2, y: 7, z: 2 }, 7, 1);
  const rig = await openScene(page, { size: { x: 16, y: 8, z: 16 }, voxels: pillar });
  await page.keyboard.press('b');

  await pressAndDragTo(page, rig.ground(8, 8), rig.top(2, 7, 2));
  await expect(page.getByTestId('box-size')).toHaveText('7 × 8 × 7');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);

  expect(await sceneVoxels(page)).toEqual(
    union(block({ x: 2, y: 0, z: 2 }, { x: 8, y: 7, z: 8 }, 1, 1), pillar),
  );
  expect(errors).toEqual([]);
});

test('F8.3c Box: releasing the button outside the 3D view still creates the clipped block', async ({
  page,
}) => {
  const rig = await openScene(page);
  await page.keyboard.press('b');
  await pressAndDragTo(page, rig.ground(10, 10), rig.ground(13, 12));
  // Over the palette panel, on the right of the view.
  await page.mouse.move(1150, 400, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  const voxels = await sceneVoxels(page);
  // Something was created, inside the grid, as one block starting at the first corner.
  expect(voxels.length).toBeGreaterThan(0);
  expect(voxels.every((voxel) => voxel.x >= 0 && voxel.x < 16 && voxel.z < 16)).toBe(
    true,
  );
  expect(voxels).toContainEqual({ x: 10, y: 0, z: 10, color: 1, step: 1 });
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 0 voxel');
});

test('F8.4 Fill: the whole contiguous region of one color changes color, and only it', async ({
  page,
}) => {
  // Region of color 5: a slab at the edge of the grid (steps 1) with a column on it
  // (step 2). Around it: a neighbor of another color, a voxel of color 5 touching only
  // by an edge, and a far voxel of color 5.
  const slab = block({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 2 }, 5, 1);
  const column = block({ x: 1, y: 1, z: 1 }, { x: 1, y: 2, z: 1 }, 5, 2);
  const others: FileVoxel[] = [
    { x: 4, y: 0, z: 0, color: 6, step: 1 },
    { x: 4, y: 0, z: 3, color: 5, step: 1 },
    { x: 9, y: 0, z: 9, color: 5, step: 2 },
  ];
  const before = union(slab, column, others);
  const rig = await openScene(page, {
    size: { x: 12, y: 12, z: 12 },
    voxels: before,
    stepCount: 2,
  });
  await pickColor(page, 200);
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: 'Remplissage' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await click(rig, rig.top(1, 2, 1));

  const recolored = [...slab, ...column].map((voxel) => ({ ...voxel, color: 200 }));
  // Steps are kept; the diagonal neighbor, the other color and the far voxel are not.
  expect(await sceneVoxels(page)).toEqual(union(before, recolored));
  await page.screenshot({ path: `${EVIDENCE}/fill-region.png` });
  await expectHistory(page, true, false);

  // One undo gives the previous colors back for the whole region.
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(union(before, recolored));
});

test('F8.4b Fill: nothing happens on the active color, on the ground or in the air', async ({
  page,
}) => {
  const voxels: FileVoxel[] = [
    { x: 5, y: 0, z: 5, color: 5, step: 1 },
    { x: 6, y: 0, z: 5, color: 5, step: 1 },
  ];
  const rig = await openScene(page, { voxels });
  await pickColor(page, 5);
  await page.keyboard.press('r');

  // The region already has the active color.
  await click(rig, rig.top(5, 0, 5));
  // The ground, and the sky above the table.
  await click(rig, rig.ground(1, 1));
  await click(rig, { x: rig.away.x + 100, y: rig.away.y });
  await expectHistory(page, false, false);
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(voxels));

  // With another color, the same click does recolor.
  await pickColor(page, 6);
  await click(rig, rig.top(5, 0, 5));
  expect(await sceneVoxels(page)).toEqual(
    sortedVoxels(voxels.map((voxel) => ({ ...voxel, color: 6 }))),
  );
});

test('F8.4c Fill: a region that fills the whole grid, edges and corners included', async ({
  page,
}) => {
  // A floor two voxels thick over the whole grid: every voxel touches an edge.
  const everything = block({ x: 0, y: 0, z: 0 }, { x: 7, y: 1, z: 7 }, 9, 1);
  const rig = await openScene(page, { size: { x: 8, y: 2, z: 8 }, voxels: everything });
  await pickColor(page, 33);
  await page.keyboard.press('r');
  await click(rig, rig.top(3, 1, 3));
  expect(await sceneVoxels(page)).toEqual(
    sortedVoxels(everything.map((voxel) => ({ ...voxel, color: 33 }))),
  );
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(everything));
});

/**
 * Turns the mirror of some axes on through the symmetry menu.
 *
 * @param page - Page of the test.
 * @param axes - Axes to turn on.
 */
async function mirrorOn(page: Page, axes: readonly ('X' | 'Y' | 'Z')[]): Promise<void> {
  await page.getByRole('button', { name: /^Symétrie/ }).click();
  const menu = page.getByRole('menu', { name: 'Axes de symétrie' });
  for (const axis of axes) {
    await menu.getByRole('menuitemcheckbox', { name: new RegExp(`Axe ${axis}`) }).click();
    await expect(
      menu.getByRole('menuitemcheckbox', { name: new RegExp(`Axe ${axis}`) }),
    ).toHaveAttribute('aria-checked', 'true');
  }
  await page.keyboard.press('Escape');
  await page.locator('canvas').focus();
}

test('F8.5 Symmetry on X: the mirror voxel is laid with the voxel, one undo removes both', async ({
  page,
}) => {
  const rig = await openScene(page, { voxels: TWO_STEPS });
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie : X' })).toBeVisible();

  await click(rig, rig.ground(3, 5));

  // Width 16: the plane is between columns 7 and 8, the image of 3 is 12.
  const both: FileVoxel[] = [
    { x: 3, y: 0, z: 5, color: 1, step: 2 },
    { x: 12, y: 0, z: 5, color: 1, step: 2 },
  ];
  expect(await sceneVoxels(page)).toEqual(union(TWO_STEPS, both));
  await page.screenshot({ path: `${EVIDENCE}/symmetry-x.png` });
  await expectHistory(page, true, false);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(TWO_STEPS));
  await expectHistory(page, false, true);
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(union(TWO_STEPS, both));

  // S turns the mirror off: the next voxel is laid alone.
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie désactivée' })).toBeVisible();
  await click(rig, rig.ground(6, 8));
  expect(await sceneVoxels(page)).toEqual(
    union(TWO_STEPS, both, [{ x: 6, y: 0, z: 8, color: 1, step: 2 }]),
  );
});

for (const width of [8, 9]) {
  test(`F8.5b Symmetry on X, grid of width ${String(width)}: the middle plane`, async ({
    page,
  }) => {
    const rig = await openScene(page, { size: { x: width, y: 8, z: 8 } });
    await page.keyboard.press('s');
    const last = width - 1;
    const image = (x: number) => last - x;

    // A cell next to the plane (even width: its image is the neighbor; odd: the cell
    // of the middle is its own image and gives a single voxel).
    const middle = Math.floor(width / 2);
    await click(rig, rig.ground(middle, 2));
    const middleVoxels =
      width % 2 === 0
        ? [
            { x: middle - 1, y: 0, z: 2, color: 1, step: 1 },
            { x: middle, y: 0, z: 2, color: 1, step: 1 },
          ]
        : [{ x: middle, y: 0, z: 2, color: 1, step: 1 }];
    expect(await sceneVoxels(page)).toEqual(sortedVoxels(middleVoxels));
    await expectFooter(page, `· ${voxelsText(middleVoxels.length)}`);

    // A cell away from the plane.
    await click(rig, rig.ground(1, 5));
    const farVoxels = [
      { x: 1, y: 0, z: 5, color: 1, step: 1 },
      { x: image(1), y: 0, z: 5, color: 1, step: 1 },
    ];
    expect(await sceneVoxels(page)).toEqual(union(middleVoxels, farVoxels));

    // Two undos, one per click, each removing the voxel with its mirror.
    await page.keyboard.press('Control+z');
    expect(await sceneVoxels(page)).toEqual(sortedVoxels(middleVoxels));
    await page.keyboard.press('Control+z');
    expect(await sceneVoxels(page)).toEqual([]);
  });
}

test('F8.5c Symmetry: Remove and Paint act on the mirror voxel too, one undo each', async ({
  page,
}) => {
  const pair: FileVoxel[] = [
    { x: 1, y: 0, z: 2, color: 5, step: 1 },
    { x: 6, y: 0, z: 2, color: 5, step: 1 },
  ];
  const lone: FileVoxel = { x: 3, y: 0, z: 6, color: 5, step: 1 };
  const rig = await openScene(page, {
    size: { x: 8, y: 8, z: 8 },
    voxels: [...pair, lone],
  });
  await page.keyboard.press('s');

  await pickColor(page, 77);
  await page.keyboard.press('p');
  await click(rig, rig.top(1, 0, 2));
  // The lone voxel has no voxel at its mirror cell (4): only it is painted.
  expect(await sceneVoxels(page)).toEqual(
    union(
      pair.map((voxel) => ({ ...voxel, color: 77 })),
      [lone],
    ),
  );
  await click(rig, rig.top(3, 0, 6));
  expect(await sceneVoxels(page)).toEqual(
    union(
      pair.map((voxel) => ({ ...voxel, color: 77 })),
      [{ ...lone, color: 77 }],
    ),
  );
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');

  await page.keyboard.press('e');
  await click(rig, rig.top(6, 0, 2));
  expect(await sceneVoxels(page)).toEqual([lone]);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(union(pair, [lone]));
});

test('F8.5d Symmetry: a drag with Add lays a mirror-symmetric line, undone in one go', async ({
  page,
}) => {
  const rig = await openScene(page, { size: { x: 10, y: 8, z: 10 } });
  await page.keyboard.press('s');
  await drag(rig, rig.ground(1, 2), rig.ground(3, 7));
  const voxels = await sceneVoxels(page);
  expect(voxels.length).toBeGreaterThanOrEqual(4);
  const cells = new Set(voxels.map((voxel) => `${String(voxel.x)},${String(voxel.z)}`));
  for (const voxel of voxels) {
    expect(cells.has(`${String(9 - voxel.x)},${String(voxel.z)}`)).toBe(true);
  }
  expect(voxels).toContainEqual({ x: 1, y: 0, z: 2, color: 1, step: 1 });
  expect(voxels).toContainEqual({ x: 8, y: 0, z: 2, color: 1, step: 1 });
  expect(voxels).toContainEqual({ x: 3, y: 0, z: 7, color: 1, step: 1 });
  await expectHistory(page, true, false);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual([]);
  await expectHistory(page, false, true);
});

test('F8.5e Symmetry: a drag whose cells are mirror images of each other (across the middle) undoes and redoes cleanly', async ({
  page,
}) => {
  // Width 9: the cells 2 to 6 of one row are their own mirror images as a set.
  const row = block({ x: 1, y: 0, z: 3 }, { x: 7, y: 0, z: 3 }, 5, 1);
  const rig = await openScene(page, { size: { x: 9, y: 8, z: 9 }, voxels: row });
  await page.keyboard.press('s');

  // Paint across the row: each voxel is reached by the pointer and by a mirror.
  await pickColor(page, 77);
  await page.keyboard.press('p');
  await drag(rig, rig.top(2, 0, 3), rig.top(6, 0, 3));
  const painted = union(row, block({ x: 2, y: 0, z: 3 }, { x: 6, y: 0, z: 3 }, 77, 1));
  expect(await sceneVoxels(page)).toEqual(painted);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(row));
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(painted);
  await page.keyboard.press('Control+z');

  // Remove across the row: same overlap, same expectation.
  await page.keyboard.press('e');
  await drag(rig, rig.top(2, 0, 3), rig.top(6, 0, 3));
  expect(await sceneVoxels(page)).toEqual(
    union(
      block({ x: 1, y: 0, z: 3 }, { x: 1, y: 0, z: 3 }, 5, 1),
      block({ x: 7, y: 0, z: 3 }, { x: 7, y: 0, z: 3 }, 5, 1),
    ),
  );
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(row));
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(row));

  // Add across an empty row.
  await page.keyboard.press('a');
  await drag(rig, rig.ground(2, 6), rig.ground(6, 6));
  const added = await sceneVoxels(page);
  expect(added.filter((voxel) => voxel.z === 6)).toHaveLength(5);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(row));
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(added);
});

test('F8.6 Symmetry with Box: the mirror block is created with the block, one undo for both', async ({
  page,
}) => {
  const rig = await openScene(page, {
    size: { x: 9, y: 8, z: 9 },
    voxels: [{ x: 4, y: 0, z: 8, color: 3, step: 1 }],
    stepCount: 2,
    currentStep: 2,
  });
  await pickColor(page, 12);
  await page.keyboard.press('b');
  await page.keyboard.press('s');

  // Apart from the plane: a block and its mirror image.
  await pressAndDragTo(page, rig.ground(1, 2), rig.ground(3, 3));
  await expect(page.getByTestId('box-size')).toHaveText('3 × 1 × 2');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  const base: FileVoxel = { x: 4, y: 0, z: 8, color: 3, step: 1 };
  const apart = union(
    [base],
    block({ x: 1, y: 0, z: 2 }, { x: 3, y: 0, z: 3 }, 12, 2),
    block({ x: 5, y: 0, z: 2 }, { x: 7, y: 0, z: 3 }, 12, 2),
  );
  expect(await sceneVoxels(page)).toEqual(apart);
  await page.screenshot({ path: `${EVIDENCE}/box-with-symmetry.png` });
  await expectFooter(page, '· 13 voxels');

  // Straddling the middle column: the block and its image overlap, no voxel twice.
  await drag(rig, rig.ground(3, 5), rig.ground(6, 5));
  const straddling = union(
    apart,
    block({ x: 2, y: 0, z: 5 }, { x: 6, y: 0, z: 5 }, 12, 2),
  );
  expect(await sceneVoxels(page)).toEqual(straddling);
  await expectFooter(page, '· 18 voxels');

  // Two undos, then two redos, each step all at once.
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual(apart);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual([base]);
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(apart);
  await page.keyboard.press('Control+y');
  expect(await sceneVoxels(page)).toEqual(straddling);
});

test('F8.6b Symmetry with Box on an even width: a block against the plane is its own image', async ({
  page,
}) => {
  const rig = await openScene(page, { size: { x: 8, y: 8, z: 8 } });
  await page.keyboard.press('b');
  await page.keyboard.press('s');
  await drag(rig, rig.ground(3, 1), rig.ground(4, 2));
  expect(await sceneVoxels(page)).toEqual(
    block({ x: 3, y: 0, z: 1 }, { x: 4, y: 0, z: 2 }, 1, 1),
  );
  await drag(rig, rig.ground(3, 4), rig.ground(5, 4));
  expect(await sceneVoxels(page)).toEqual(
    union(
      block({ x: 3, y: 0, z: 1 }, { x: 4, y: 0, z: 2 }, 1, 1),
      block({ x: 2, y: 0, z: 4 }, { x: 5, y: 0, z: 4 }, 1, 1),
    ),
  );
  await expectFooter(page, '· 8 voxels');
});

test('F8.6c Symmetry on X and Z with Box: four blocks, and a box past the grid stays symmetric', async ({
  page,
}) => {
  const rig = await openScene(page, { size: { x: 9, y: 8, z: 9 } });
  await page.keyboard.press('b');
  await mirrorOn(page, ['X', 'Z']);
  await expect(page.getByRole('button', { name: 'Symétrie : X, Z' })).toBeVisible();

  await drag(rig, rig.ground(1, 1), rig.ground(2, 2));
  const four = union(
    block({ x: 1, y: 0, z: 1 }, { x: 2, y: 0, z: 2 }, 1, 1),
    block({ x: 6, y: 0, z: 1 }, { x: 7, y: 0, z: 2 }, 1, 1),
    block({ x: 1, y: 0, z: 6 }, { x: 2, y: 0, z: 7 }, 1, 1),
    block({ x: 6, y: 0, z: 6 }, { x: 7, y: 0, z: 7 }, 1, 1),
  );
  expect(await sceneVoxels(page)).toEqual(four);
  await page.keyboard.press('Control+z');
  expect(await sceneVoxels(page)).toEqual([]);

  // Past the grid on a side: the clipped block and its mirror images.
  const beyond = rig.ground(-2, 3);
  expect(rig.inside(beyond)).toBe(true);
  await drag(rig, rig.ground(1, 1), beyond);
  const voxels = await sceneVoxels(page);
  const cells = new Set(voxels.map((voxel) => `${String(voxel.x)},${String(voxel.z)}`));
  expect(voxels.length).toBeGreaterThan(0);
  for (const voxel of voxels) {
    expect(voxel.x).toBeGreaterThanOrEqual(0);
    expect(voxel.x).toBeLessThanOrEqual(8);
    expect(cells.has(`${String(8 - voxel.x)},${String(voxel.z)}`)).toBe(true);
    expect(cells.has(`${String(voxel.x)},${String(8 - voxel.z)}`)).toBe(true);
  }
});

test('F8.7 a series of edits is undone then redone step by step, through every state', async ({
  page,
}) => {
  const rig = await openScene(page);
  const states: FileVoxel[][] = [[]];

  // 1. Add a voxel.
  await click(rig, rig.ground(2, 2));
  states.push(await sceneVoxels(page));
  // 2. A box of color 40.
  await pickColor(page, 40);
  await page.keyboard.press('b');
  await drag(rig, rig.ground(6, 6), rig.ground(8, 7));
  states.push(await sceneVoxels(page));
  // 3. Fill the box with color 9.
  await pickColor(page, 9);
  await page.keyboard.press('r');
  await click(rig, rig.top(7, 0, 6));
  states.push(await sceneVoxels(page));
  // 4. Paint the first voxel with color 60.
  await pickColor(page, 60);
  await page.keyboard.press('p');
  await click(rig, rig.top(2, 0, 2));
  states.push(await sceneVoxels(page));
  // 5. Remove it.
  await page.keyboard.press('e');
  await click(rig, rig.top(2, 0, 2));
  states.push(await sceneVoxels(page));

  expect(states.map((voxels) => voxels.length)).toEqual([0, 1, 7, 7, 7, 6]);
  expect(states[2]?.filter((voxel) => voxel.color === 40)).toHaveLength(6);
  expect(states[3]?.filter((voxel) => voxel.color === 9)).toHaveLength(6);
  expect(states[3]?.[0]?.color).toBe(1);
  expect(states[4]?.find((voxel) => voxel.x === 2)?.color).toBe(60);

  for (let index = states.length - 2; index >= 0; index -= 1) {
    await page.keyboard.press('Control+z');
    expect(await sceneVoxels(page)).toEqual(states[index]);
  }
  await expectHistory(page, false, true);
  // The first redo is Ctrl+Y, the others Ctrl+Shift+Z: both work.
  for (let index = 1; index < states.length; index += 1) {
    await page.keyboard.press(index % 2 === 1 ? 'Control+y' : 'Control+Shift+z');
    expect(await sceneVoxels(page)).toEqual(states[index]);
  }
  await expectHistory(page, true, false);

  // A new edit after two undos drops the undone ones.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectHistory(page, true, true);
  await page.keyboard.press('a');
  await click(rig, rig.ground(12, 12));
  await expectHistory(page, true, false);
  expect(await sceneVoxels(page)).toEqual(
    union(states[3] ?? [], [{ x: 12, y: 0, z: 12, color: 60, step: 1 }]),
  );

  // The last state is what a reload brings back.
  const last = await sceneVoxels(page);
  await expect
    .poll(async () => {
      return sortedVoxels((await readAutosave(page))?.project.voxels ?? []);
    })
    .toEqual(last);
  await page.reload();
  await openEditor(page);
  expect(await sceneVoxels(page)).toEqual(last);
});

test('F8.8 replaying an earlier step refuses the tools with a message, then editing works again on the last step', async ({
  page,
}) => {
  const voxels: FileVoxel[] = [
    { x: 1, y: 0, z: 1, color: 3, step: 1 },
    { x: 2, y: 0, z: 1, color: 3, step: 2 },
    { x: 3, y: 0, z: 1, color: 3, step: 3 },
  ];
  const rig = await openScene(page, { size: { x: 12, y: 12, z: 12 }, voxels });
  await page.keyboard.press('r');
  await page.keyboard.press('b');
  await expect(page.getByRole('button', { name: 'Boîte' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.locator('[data-step="1"]').click();
  await expect(page.getByRole('button', { name: 'Boîte' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Symétrie/ })).toBeDisabled();

  // A drag with the Box tool, a shortcut and an undo: all refused, with the reason.
  await drag(rig, rig.ground(6, 6), rig.ground(8, 8));
  await expect(
    message(page, 'status', 'Revenez à la dernière étape pour modifier la scène.'),
  ).toHaveCount(1);
  await page.keyboard.press('r');
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Boîte' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: /^Symétrie désactivée/ })).toBeDisabled();
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(voxels));
  await page.screenshot({ path: `${EVIDENCE}/box-refused-on-earlier-step.png` });

  // Back on the last step, the same drag creates the block, at step 3.
  await page.locator('[data-step="3"]').click();
  await expect(page.getByRole('button', { name: 'Boîte' })).toBeEnabled();
  await drag(rig, rig.ground(6, 6), rig.ground(8, 8));
  expect(await sceneVoxels(page)).toEqual(
    union(voxels, block({ x: 6, y: 0, z: 6 }, { x: 8, y: 0, z: 8 }, 1, 3)),
  );
});

test('F8.8b a drag in progress is not disturbed by step, undo or replay keys', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const voxels: FileVoxel[] = [
    { x: 1, y: 0, z: 1, color: 3, step: 1 },
    { x: 2, y: 0, z: 1, color: 3, step: 2 },
  ];
  const rig = await openScene(page, { size: { x: 12, y: 12, z: 12 }, voxels });
  await page.keyboard.press('b');
  await pressAndDragTo(page, rig.ground(6, 6), rig.ground(8, 8));
  await expect(page.getByTestId('box-size')).toHaveText('3 × 1 × 3');

  // Undo, a new step, and the keys of the strip, while the button is down.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('n');
  await page.locator('[data-step="2"]').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('box-size')).toHaveText('3 × 1 × 3');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);

  expect(await sceneVoxels(page)).toEqual(
    union(voxels, block({ x: 6, y: 0, z: 6 }, { x: 8, y: 0, z: 8 }, 1, 2)),
  );
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(2);
  await expect(page.locator('[data-step="2"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Boîte' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('F8.9 the shortcuts B, R and S, Escape, Ctrl+Z and Ctrl+Y, and none of them inside a text field', async ({
  page,
}) => {
  const rig = await openScene(page);
  const pressed = async (name: string): Promise<void> => {
    await expect(page.getByRole('button', { name })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  };
  await page.keyboard.press('b');
  await pressed('Boîte');
  await page.keyboard.press('r');
  await pressed('Remplissage');
  await page.keyboard.press('B');
  await pressed('Boîte');
  await page.keyboard.press('e');
  await pressed('Supprimer');
  await page.keyboard.press('p');
  await pressed('Peindre');
  await page.keyboard.press('a');
  await pressed('Ajouter');

  // The mirror: S on, S off.
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie : X' })).toHaveAttribute(
    'data-selected',
    'true',
  );
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie désactivée' })).toBeVisible();

  // In a text field a letter is a letter.
  const hex = page.getByLabel('Code hexadécimal');
  await hex.focus();
  await page.keyboard.type('rbs');
  await pressed('Ajouter');
  await expect(page.getByRole('button', { name: 'Symétrie désactivée' })).toBeVisible();
  await hex.fill('#808080');
  await hex.press('Enter');
  await page.locator('canvas').focus();

  // Undo and redo, from the keyboard, with the three spellings.
  await click(rig, rig.ground(4, 4));
  await expectFooter(page, '· 1 voxel');
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 0 voxel');
  await page.keyboard.press('Control+y');
  await expectFooter(page, '· 1 voxel');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expectFooter(page, '· 1 voxel');

  // Escape alone changes nothing.
  await page.keyboard.press('Escape');
  await pressed('Ajouter');
  await expectFooter(page, '· 1 voxel');
});

test('F8.9b the tools and the symmetry menu work from the keyboard alone', async ({
  page,
}) => {
  await openScene(page);
  const toolbar = page.getByRole('toolbar', { name: 'Outils' });
  const box = toolbar.getByRole('button', { name: 'Boîte' });
  await box.focus();
  await page.keyboard.press('Enter');
  await expect(box).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(toolbar.getByRole('button', { name: 'Remplissage' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(toolbar.getByRole('button', { name: 'Remplissage' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Down to the symmetry button, open its menu with Right, turn X on with Space.
  await page.keyboard.press('ArrowDown');
  await expect(toolbar.getByRole('button', { name: /^Symétrie/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const menu = page.getByRole('menu', { name: 'Axes de symétrie' });
  await expect(menu.getByRole('menuitemcheckbox', { name: /Axe X/ })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(menu.getByRole('menuitemcheckbox', { name: /Axe X/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Symétrie : X' })).toBeFocused();
});

test('F8.10 reloading in the middle of a box drag leaves the scene as it was', async ({
  page,
}) => {
  const rig = await openScene(page, { voxels: TWO_STEPS });
  await expect
    .poll(async () => {
      return (await readAutosave(page))?.project.voxels.length;
    })
    .toBe(2);
  await page.keyboard.press('b');
  await pressAndDragTo(page, rig.ground(4, 4), rig.ground(9, 9));
  await expect(page.getByTestId('box-size')).toBeAttached();

  await page.reload();
  await openEditor(page);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  expect(await sceneVoxels(page)).toEqual(sortedVoxels(TWO_STEPS));
  await expect(message(page, 'alert', '')).toHaveCount(0);
  await expect(page.getByTestId('box-size')).toHaveCount(0);
});

test('F8.11 another mouse button does not end a box drag, and the symmetry is the one of the press', async ({
  page,
}) => {
  const rig = await openScene(page, { size: { x: 10, y: 8, z: 10 } });
  await page.keyboard.press('b');
  await pressAndDragTo(page, rig.ground(2, 3), rig.ground(3, 4));
  await expect(page.getByTestId('box-size')).toHaveText('2 × 1 × 2');

  // The right button belongs to the camera: pressing and releasing it keeps the box.
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await expect(page.getByTestId('box-size')).toHaveText('2 × 1 × 2');
  // The mirror turned on during the drag applies from the next gesture only.
  await page.keyboard.press('s');
  await page.mouse.up();
  await page.mouse.move(rig.away.x, rig.away.y);
  expect(await sceneVoxels(page)).toEqual(
    block({ x: 2, y: 0, z: 3 }, { x: 3, y: 0, z: 4 }, 1, 1),
  );
  await drag(rig, rig.ground(1, 6), rig.ground(1, 6));
  expect(await sceneVoxels(page)).toEqual(
    union(block({ x: 2, y: 0, z: 3 }, { x: 3, y: 0, z: 4 }, 1, 1), [
      { x: 1, y: 0, z: 6, color: 1, step: 1 },
      { x: 8, y: 0, z: 6, color: 1, step: 1 },
    ]),
  );
});

/**
 * Known fault, kept as an expected failure so that it is noticed when it is fixed: a box
 * of more cells than the limit of 262 144 creates nothing, and the interface says
 * nothing about it after the release (only the outline is not filled during the drag).
 * Remove the `test.fail` when a message is shown.
 */
test.fail(
  'F8.12 a box too large to be created says why it created nothing',
  async ({ page }) => {
    // A pillar of 70 voxels in a 100³ grid; a box from the ground to its top covers
    // 61 × 71 × 61 = 264 191 cells.
    const pillar = block({ x: 0, y: 0, z: 0 }, { x: 0, y: 69, z: 0 }, 7, 1);
    const rig = await openScene(page, {
      size: { x: 100, y: 100, z: 100 },
      voxels: pillar,
    });
    const messages = page
      .getByRole('status', { includeHidden: true })
      .or(page.getByRole('alert', { includeHidden: true }));
    const before = await messages.count();
    await page.keyboard.press('b');
    await pressAndDragTo(page, rig.ground(60, 60), rig.top(0, 69, 0));
    await expect(page.getByTestId('box-size')).toHaveText('61 × 71 × 61');
    await page.mouse.up();
    await page.mouse.move(rig.away.x, rig.away.y);
    await expect(page.getByTestId('box-size')).toHaveCount(0);
    // Nothing was created...
    await expectFooter(page, '· 70 voxels');
    await expectHistory(page, false, false);
    // ... and the user is told why: a message has appeared.
    await expect.poll(() => messages.count()).toBeGreaterThan(before);
  },
);
