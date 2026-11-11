/**
 * End-to-end tests of the F9 scenarios on the production build, through the editor
 * interface: the maquette preview shown by the switch of the top bar, editing in the
 * preview with shadows that follow, the step replay in the preview (a hidden voxel
 * leaves no shadow nor occlusion), the PNG capture, and the fallback when the preview
 * cannot run on the graphics card, for want of a capability or because it fails to
 * start. Images are compared pixel by pixel, decoded in the page.
 */
import { readFile } from 'node:fs/promises';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { createScene, setSceneSteps, type Scene } from '../src/features/scene';
import { serializeProject } from '../src/features/storage/project-file';

import {
  clickAndLeave,
  expectCanvas,
  openEditor,
  viewportPoints,
  type PagePoint,
} from './support';

/** A rectangle of an image, in pixels; `right` and `bottom` are excluded. */
interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What differs between two images. */
interface ImageDifference {
  /** Size of the first image, in pixels. */
  readonly width: number;
  readonly height: number;
  /** Whether both images have that size; the other fields are meaningless otherwise. */
  readonly sameSize: boolean;
  /** Largest difference between the values of a channel of one pixel, 0 to 255. */
  readonly largest: number;
  /** Number of pixels with a channel that differs by more than the tolerance. */
  readonly changed: number;
  /** Smallest rectangle that holds those pixels; `null` when there is none. */
  readonly bounds: PixelBox | null;
  /** Number of those pixels that lie outside the `outside` rectangle of the request. */
  readonly changedOutside: number;
}

/**
 * Largest difference accepted between two renders of what should be the same picture,
 * in levels of a color channel out of 255: rounding in the lighting can move a pixel by
 * a level or two, a missing shadow or occlusion moves many pixels by tens of levels.
 */
const SAME_PICTURE_TOLERANCE = 3;

/**
 * Largest difference accepted between a screenshot of the canvas and the PNG file the
 * application captures from it, in levels out of 255. A screenshot goes through the
 * compositor of the browser, which moves the pixels along the edges of the model by up
 * to 5 levels (measured in the editing view too); a grid line, a cursor or a shadow
 * differs by tens of levels.
 */
const SCREENSHOT_TOLERANCE = 8;

/**
 * Time allowed to the tests that draw the preview many times, in milliseconds. The
 * default configuration runs Chromium with a software renderer, where each frame of the
 * preview takes a noticeable fraction of a second.
 */
const PREVIEW_TEST_TIMEOUT_MS = 120_000;

/**
 * Compares two PNG images pixel by pixel.
 *
 * @param page - Page used to decode the images.
 * @param first - First PNG file.
 * @param second - Second PNG file.
 * @param tolerance - Difference of a channel, in levels, up to which two pixels count
 *   as the same.
 * @param outside - Rectangle of which `changedOutside` counts the changed pixels out.
 * @returns What differs.
 */
async function compareImages(
  page: Page,
  first: Buffer,
  second: Buffer,
  tolerance = 0,
  outside: PixelBox | null = null,
): Promise<ImageDifference> {
  return page.evaluate(
    async ({ images, tolerated, excluded }) => {
      const decode = async (base64: string): Promise<ImageData> => {
        // Decoded from the bytes rather than through an image address: the Content Security
        // Policy of the application allows no `data:` image.
        const png = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
        const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (context === null) throw new Error('No 2D canvas context to decode a PNG.');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [a, b] = await Promise.all(images.map(decode));
      if (a === undefined || b === undefined) throw new Error('Two images are needed.');
      const { width, height } = a;
      if (b.width !== width || b.height !== height) {
        return {
          width,
          height,
          sameSize: false,
          largest: 255,
          changed: width * height,
          bounds: null,
          changedOutside: width * height,
        };
      }
      let largest = 0;
      let changed = 0;
      let changedOutside = 0;
      let left = width;
      let top = height;
      let right = 0;
      let bottom = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          let difference = 0;
          for (let channel = 0; channel < 3; channel += 1) {
            difference = Math.max(
              difference,
              Math.abs((a.data[offset + channel] ?? 0) - (b.data[offset + channel] ?? 0)),
            );
          }
          largest = Math.max(largest, difference);
          if (difference <= tolerated) continue;
          changed += 1;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x + 1);
          bottom = Math.max(bottom, y + 1);
          const inside =
            excluded !== null &&
            x >= excluded.left &&
            x < excluded.right &&
            y >= excluded.top &&
            y < excluded.bottom;
          if (!inside) changedOutside += 1;
        }
      }
      return {
        width,
        height,
        sameSize: true,
        largest,
        changed,
        bounds: changed === 0 ? null : { left, top, right, bottom },
        changedOutside,
      };
    },
    {
      images: [first.toString('base64'), second.toString('base64')],
      tolerated: tolerance,
      excluded: outside,
    },
  );
}

/**
 * Measures how much the brightness varies in the middle of an image: the difference
 * between its lightest and its darkest pixel in a square around the center. On the empty
 * table, that square holds grid lines in the editing view and plain wood in the preview.
 *
 * @param page - Page used to decode the image.
 * @param png - PNG file.
 * @returns The difference, in levels of the mean of the three channels, 0 to 255.
 */
async function centerContrast(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    /**
     * Half the side of the measured square, in pixels: wide enough to hold a grid line
     * in each direction, small enough to stay inside the footprint of the grid.
     */
    const reach = 12;
    // Decoded from the bytes rather than through an image address: the Content Security
    // Policy of the application allows no `data:` image.
    const png = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('No 2D canvas context to decode a PNG.');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(
      Math.floor(image.width / 2) - reach,
      Math.floor(image.height / 2) - reach,
      2 * reach,
      2 * reach,
    );
    let darkest = 255;
    let lightest = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      const level =
        ((data[offset] ?? 0) + (data[offset + 1] ?? 0) + (data[offset + 2] ?? 0)) / 3;
      darkest = Math.min(darkest, level);
      lightest = Math.max(lightest, level);
    }
    return lightest - darkest;
  }, png.toString('base64'));
}

/**
 * Waits until the canvas stops changing, then captures it: the preview draws a frame
 * after each change, and a new viewport needs a moment to draw its first one.
 *
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot equal to the one taken just before it.
 */
async function settledScreenshot(canvas: Locator): Promise<Buffer> {
  let previous = await canvas.screenshot();
  await expect
    .poll(async () => {
      const current = await canvas.screenshot();
      const settled = current.equals(previous);
      previous = current;
      return settled;
    })
    .toBe(true);
  return previous;
}

/**
 * The switch of the top bar that shows the maquette preview.
 *
 * @param page - Page of the test.
 * @returns The switch.
 */
function previewSwitch(page: Page): Locator {
  return page.getByRole('switch', { name: 'Aperçu maquette' });
}

/**
 * Flips the switch of the maquette preview with the mouse, then takes the pointer and
 * the focus away from it: its tooltip is drawn over the top of the canvas.
 *
 * @param page - Page of the test.
 * @param canvas - The canvas of the viewport.
 * @param disabled - `true` to click a switch that is disabled: it stays focusable, so
 *   the click reaches it, but Playwright would otherwise wait for it to be enabled.
 */
async function clickPreviewSwitch(
  page: Page,
  canvas: Locator,
  disabled = false,
): Promise<void> {
  const { away } = await viewportPoints(canvas);
  await previewSwitch(page).click({ force: disabled });
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
}

/**
 * Shows the maquette preview and waits until the canvas has changed and settled.
 *
 * @param page - Page of the test, in the editing view, pointer away from the scene.
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot of the preview, pointer away from the scene.
 */
async function showPreview(page: Page, canvas: Locator): Promise<Buffer> {
  const edit = await canvas.screenshot();
  await clickPreviewSwitch(page, canvas);
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expectCanvas(canvas, edit, false);
  return settledScreenshot(canvas);
}

/**
 * Finds a message of the interface by its text, whether or not it is visible (the
 * shared `openEditor` helper hides the message region for canvas screenshots).
 *
 * @param page - Page of the test.
 * @param text - Text the message must contain.
 * @returns The matching messages.
 */
function message(page: Page, text: string): Locator {
  return page.getByRole('status', { includeHidden: true }).filter({ hasText: text });
}

/**
 * Opens a scene through the "Ouvrir" button, as a project file.
 *
 * @param page - Page of the test; its scene must have no unsaved change, otherwise the
 *   application asks for a confirmation.
 * @param scene - Scene to open.
 * @param summary - Text the timeline shows once the scene is open, for example
 *   "Étape 3 / 3".
 */
async function openScene(page: Page, scene: Scene, summary: string): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  await (
    await choosing
  ).setFiles({
    name: 'scene.voxstudio',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeProject(scene)),
  });
  await expect(page.getByRole('contentinfo')).toContainText(summary);
}

/** A captured PNG file. */
interface CapturedFile {
  /** Name proposed for the download. */
  readonly fileName: string;
  /** Content of the file. */
  readonly bytes: Buffer;
  /** Width and height read in the header of the file, in pixels. */
  readonly width: number;
  readonly height: number;
}

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Runs "Capture PNG" from the keyboard, so that the pointer stays where it is, and reads
 * the downloaded file.
 *
 * @param page - Page of the test.
 * @param canvas - The canvas of the viewport; it gets the focus back afterwards.
 * @param announcement - Text of the message the capture must show, when given. It is
 *   watched for while the capture runs: a success message only stays a few seconds.
 * @param size - `double` to choose "×2" in the menu of sizes next to the button instead
 *   of pressing the button itself (size of the viewport).
 * @returns The file, checked to be a PNG, with the size its header declares.
 */
async function capture(
  page: Page,
  canvas: Locator,
  announcement?: string,
  size: 'viewport' | 'double' = 'viewport',
): Promise<CapturedFile> {
  const downloading = page.waitForEvent('download');
  const announced =
    announcement === undefined
      ? Promise.resolve()
      : expect(message(page, announcement)).not.toHaveCount(0, { timeout: 30_000 });
  if (size === 'viewport') {
    await page.getByRole('button', { name: 'Capture PNG' }).focus();
    await page.keyboard.press('Enter');
  } else {
    // The menu opens from the keyboard on its first item; the second one is ×2.
    await page.getByRole('button', { name: 'Taille de la capture' }).focus();
    await page.keyboard.press('Enter');
    const double = page.getByRole('menuitem', { name: '×2 · double taille' });
    await page.keyboard.press('ArrowDown');
    await expect(double).toBeFocused();
    await page.keyboard.press('Enter');
  }
  const download = await downloading;
  await announced;
  const bytes = await readFile(await download.path());
  await canvas.focus();
  expect(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
  // The header chunk follows the signature: length, "IHDR", width, height.
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return {
    fileName: download.suggestedFilename(),
    bytes,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

/**
 * Reads the size of the drawing buffer of the viewport.
 *
 * @param canvas - The canvas of the viewport.
 * @returns Its width and height, in real pixels.
 */
async function bufferSize(canvas: Locator): Promise<{ width: number; height: number }> {
  return canvas.evaluate((element) => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error('Not a canvas.');
    return { width: element.width, height: element.height };
  });
}

/**
 * Presses the left button at a point and drags to another one, then releases.
 *
 * @param page - Page of the test.
 * @param from - Where the drag starts.
 * @param to - Where the button is released.
 * @param away - Where to leave the pointer afterwards.
 */
async function drag(
  page: Page,
  from: PagePoint,
  to: PagePoint,
  away: PagePoint,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // Several moves, as a hand would make: each one updates the far corner.
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(away.x, away.y);
}

/** Size of the grid of the replay scenes, in voxels: large voxels on screen. */
const REPLAY_GRID = { x: 16, y: 16, z: 16 };

/** Number of voxels of the first step of the replay scenes. */
const REPLAY_FIRST_STEP_VOXELS = 64;

/**
 * Builds the scene of the replay test.
 *
 * Step 1 is a flat slab. Step 2 is a column standing on it. Step 3 is a wall against
 * the slab, on the side the light comes from, and a block floating above it. In the
 * complete scene, the voxels of steps 2 and 3 cast their shadow on the slab and on the
 * table and darken the slab where they touch it.
 *
 * @param stepCount - 3 for the complete scene, 1 for the scene that only holds step 1.
 * @returns The scene, positioned on its last step.
 */
function createReplayScene(stepCount: 1 | 3): Scene {
  const scene = createScene(REPLAY_GRID, 'Relecture');
  const { grid } = scene;
  for (let x = 5; x < 13; x += 1) {
    for (let z = 4; z < 12; z += 1) grid.setVoxel(x, 0, z, 44, 1);
  }
  if (stepCount === 3) {
    for (let y = 1; y < 7; y += 1) {
      for (const [x, z] of [
        [7, 8],
        [8, 8],
        [7, 9],
        [8, 9],
      ] as const) {
        grid.setVoxel(x, y, z, 200, 2);
      }
    }
    for (let z = 4; z < 12; z += 1) {
      for (let y = 0; y < 5; y += 1) grid.setVoxel(4, y, z, 20, 3);
    }
    for (let x = 9; x < 12; x += 1) {
      for (let z = 5; z < 8; z += 1) grid.setVoxel(x, 9, z, 153, 3);
    }
  }
  setSceneSteps(scene, stepCount, stepCount);
  return scene;
}

/**
 * Makes the browser report no way to draw into high-precision images, the capability
 * the maquette preview probes. Serialized into the page before the application starts:
 * it cannot use anything defined outside its own body.
 */
function removeFloatColorBuffers(): void {
  const original: unknown = Reflect.get(WebGL2RenderingContext.prototype, 'getExtension');
  if (typeof original !== 'function') return;
  Reflect.set(
    WebGL2RenderingContext.prototype,
    'getExtension',
    function (this: unknown, name: unknown): unknown {
      if (name === 'EXT_color_buffer_float' || name === 'EXT_color_buffer_half_float') {
        return null;
      }
      const extension: unknown = Reflect.apply(original, this, [name]);
      return extension;
    },
  );
}

/**
 * Makes the browser report that a shader of the maquette preview failed to link, as a
 * graphics driver that rejects it would. Serialized into the page before the application
 * starts: it cannot use anything defined outside its own body.
 */
function failPreviewShader(): void {
  const prototype = WebGL2RenderingContext.prototype;
  const attach: unknown = Reflect.get(prototype, 'attachShader');
  const read: unknown = Reflect.get(prototype, 'getProgramParameter');
  if (typeof attach !== 'function' || typeof read !== 'function') return;
  /** Programs made of a shader of the last pass of the preview. */
  const refused = new WeakSet();
  Reflect.set(
    prototype,
    'attachShader',
    function (this: WebGL2RenderingContext, program: WebGLProgram, shader: WebGLShader) {
      // The renderer writes the name of the material at the top of its shaders.
      if (this.getShaderSource(shader)?.includes('MaquetteComposite') === true) {
        refused.add(program);
      }
      Reflect.apply(attach, this, [program, shader]);
    },
  );
  Reflect.set(
    prototype,
    'getProgramParameter',
    function (
      this: WebGL2RenderingContext,
      program: WebGLProgram,
      name: number,
    ): unknown {
      if (name === this.LINK_STATUS && refused.has(program)) return false;
      const value: unknown = Reflect.apply(read, this, [program, name]);
      return value;
    },
  );
}

/** A way for the maquette preview to be unable to run, simulated in the page. */
interface PreviewFailure {
  /** What happens, to complete the title of the test. */
  readonly title: string;
  /** Script that simulates it, installed before the application starts. */
  readonly simulate: () => void;
  /** What the interface says about it, in French. */
  readonly reason: string;
}

const PREVIEW_FAILURES: readonly PreviewFailure[] = [
  {
    title: 'the graphics card lacks a capability it needs',
    simulate: removeFloatColorBuffers,
    reason:
      'cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision',
  },
  {
    title: 'one of its shaders does not compile',
    simulate: failPreviewShader,
    reason: "l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur",
  },
];

test('the switch shows the maquette preview without the grid, and gives the editing view back', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const edit = await canvas.screenshot();
  const toggle = previewSwitch(page);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  // From the keyboard: the switch is a tab stop, Space flips it.
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await canvas.focus();
  await expectCanvas(canvas, edit, false);
  const preview = await settledScreenshot(canvas);

  // The table and the backdrop stay, the grid lines go: the middle of the empty table
  // is plain in the preview, lined in the editing view.
  expect(await centerContrast(page, edit)).toBeGreaterThan(8);
  expect(await centerContrast(page, preview)).toBeLessThan(4);

  await clickPreviewSwitch(page, canvas);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, edit, true);

  // The same picture each time the preview is shown.
  await clickPreviewSwitch(page, canvas);
  await expectCanvas(canvas, preview, true);
});

test('a voxel laid in the preview shows with its shadow, and undo removes both', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const editEmpty = await canvas.screenshot();

  // In the editing view a voxel only changes the pixels it covers.
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, editEmpty, false);
  const silhouette = (await compareImages(page, editEmpty, await canvas.screenshot()))
    .bounds;
  if (silhouette === null) throw new Error('The voxel changed no pixel.');
  await page.keyboard.press('Control+z');
  await expectCanvas(canvas, editEmpty, true);

  const previewEmpty = await showPreview(page, canvas);

  // The hover cursor shows in the preview too.
  await page.mouse.move(center.x, center.y);
  await expectCanvas(canvas, previewEmpty, false);
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, previewEmpty, true);

  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('· 1 voxel');
  await expectCanvas(canvas, previewEmpty, false);
  const previewVoxel = await settledScreenshot(canvas);
  // Around the voxel, the table changed as well: its shadow and its contact occlusion.
  const around = {
    left: silhouette.left - 2,
    top: silhouette.top - 2,
    right: silhouette.right + 2,
    bottom: silhouette.bottom + 2,
  };
  const laid = await compareImages(
    page,
    previewEmpty,
    previewVoxel,
    SAME_PICTURE_TOLERANCE,
    around,
  );
  expect(laid.changedOutside).toBeGreaterThan(20);

  await page.keyboard.press('Control+z');
  await expect(page.getByRole('contentinfo')).toContainText('· 0 voxel');
  await expectCanvas(canvas, previewEmpty, true);
});

test('every tool edits the scene in the preview, and the picture follows', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const status = page.getByRole('contentinfo');
  await page.mouse.move(away.x, away.y);
  const empty = await showPreview(page, canvas);

  // Ajouter, twice along the same line of sight, then Supprimer on the second voxel.
  await clickAndLeave(page, center, away);
  await expectCanvas(canvas, empty, false);
  const one = await settledScreenshot(canvas);
  await clickAndLeave(page, center, away);
  await expect(status).toContainText('· 2 voxels');
  await expectCanvas(canvas, one, false);
  const two = await settledScreenshot(canvas);
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await clickAndLeave(page, center, away);
  await expect(status).toContainText('· 1 voxel');
  await canvas.focus();
  await expectCanvas(canvas, one, true);

  // Peindre the remaining voxel with another color.
  await page.getByRole('gridcell', { name: /^Couleur 200,/ }).click();
  await page.getByRole('button', { name: 'Peindre' }).click();
  await clickAndLeave(page, center, away);
  await canvas.focus();
  await expectCanvas(canvas, one, false);
  const painted = await settledScreenshot(canvas);
  expect(painted.equals(two)).toBe(false);

  // Boîte, dragged on the table away from the voxel.
  await page.getByRole('button', { name: 'Boîte' }).click();
  await drag(
    page,
    { x: center.x - 120, y: center.y + 60 },
    { x: center.x - 40, y: center.y + 110 },
    away,
  );
  await expect(status).not.toContainText('· 1 voxel');
  await canvas.focus();
  await expectCanvas(canvas, painted, false);
  const boxed = await settledScreenshot(canvas);

  // Remplissage of the painted voxel with a third color.
  await page.getByRole('gridcell', { name: /^Couleur 120,/ }).click();
  await page.getByRole('button', { name: 'Remplissage' }).click();
  await clickAndLeave(page, center, away);
  await canvas.focus();
  await expectCanvas(canvas, boxed, false);

  // The mirror plane of the symmetry shows over the preview.
  const filled = await settledScreenshot(canvas);
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie : X' })).toBeVisible();
  await expectCanvas(canvas, filled, false);
  await page.keyboard.press('s');
  await expectCanvas(canvas, filled, true);

  // Annuler, back to the empty table: fill, box, paint, then the first voxel. The
  // second voxel and its removal are still in the history.
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Control+z');
  await expectCanvas(canvas, one, true);
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Control+z');
  await expect(status).toContainText('· 0 voxel');
  await expectCanvas(canvas, empty, true);
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('in the preview, a scene shown at step 1 is the picture of a scene that only holds step 1', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);

  await openScene(
    page,
    createReplayScene(1),
    `Étape 1 / 1 · ${String(REPLAY_FIRST_STEP_VOXELS)} voxels`,
  );
  await page.mouse.move(away.x, away.y);
  const firstStepOnly = await showPreview(page, canvas);

  // The complete scene opens in the preview: its viewport keeps the mode chosen.
  await openScene(page, createReplayScene(3), 'Étape 3 / 3');
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, firstStepOnly, false);
  const complete = await settledScreenshot(canvas);

  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await expect(page.getByRole('contentinfo')).toContainText(
    `Étape 1 / 3 · ${String(REPLAY_FIRST_STEP_VOXELS)} voxels`,
  );
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, complete, false);
  const replayed = await settledScreenshot(canvas);

  // Neither the voxels of the later steps, nor their shadow, nor their occlusion.
  const hidden = await compareImages(
    page,
    firstStepOnly,
    replayed,
    SAME_PICTURE_TOLERANCE,
  );
  expect(hidden.sameSize).toBe(true);
  expect(hidden.largest).toBeLessThanOrEqual(SAME_PICTURE_TOLERANCE);
  expect(hidden.changed).toBe(0);

  // The comparison is not blind: the later steps change the picture, shadows included.
  const shown = await compareImages(
    page,
    firstStepOnly,
    complete,
    SAME_PICTURE_TOLERANCE,
  );
  expect(shown.changed).toBeGreaterThan(5000);

  // Back on the last step, the complete picture again.
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  await expectCanvas(canvas, complete, true);
});

test('Capture PNG downloads the preview without interface, whatever the mode shown, and leaves the view as it was', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('· 2 voxels');
  await canvas.focus();
  const edit = await settledScreenshot(canvas);
  const size = await bufferSize(canvas);

  // From the editing view, with the hover cursor on screen.
  await page.mouse.move(center.x, center.y);
  await expectCanvas(canvas, edit, false);
  const hovered = await capture(
    page,
    canvas,
    `« Scène sans titre.png » capturé · ${String(size.width)} × ${String(size.height)} px`,
  );
  expect(hovered.fileName).toBe('Scène sans titre.png');
  expect({ width: hovered.width, height: hovered.height }).toEqual(size);

  // The mode shown and the camera did not change.
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, edit, true);

  // The same file whether or not the pointer is over the view: no cursor in the image.
  const unhovered = await capture(page, canvas);
  expect(unhovered.bytes.equals(hovered.bytes)).toBe(true);

  // The same file from the preview, and it is the picture of the preview: no grid, no
  // axes, no interface.
  const preview = await showPreview(page, canvas);
  const fromPreview = await capture(page, canvas);
  expect(fromPreview.bytes.equals(hovered.bytes)).toBe(true);
  const captured = await compareImages(
    page,
    preview,
    fromPreview.bytes,
    SCREENSHOT_TOLERANCE,
  );
  expect(captured.sameSize).toBe(true);
  expect(captured.changed).toBe(0);
  const fromEdit = await compareImages(
    page,
    edit,
    fromPreview.bytes,
    SCREENSHOT_TOLERANCE,
  );
  expect(fromEdit.changed).toBeGreaterThan(5000);

  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expectCanvas(canvas, preview, true);
});

test('the ×2 capture of the menu of sizes downloads the preview at twice the size of the viewport', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expect(page.getByRole('contentinfo')).toContainText('· 1 voxel');
  await canvas.focus();
  const edit = await settledScreenshot(canvas);
  const size = await bufferSize(canvas);
  const double = { width: 2 * size.width, height: 2 * size.height };

  const captured = await capture(
    page,
    canvas,
    `« Scène sans titre.png » capturé · ${String(double.width)} × ${String(double.height)} px`,
    'double',
  );
  expect(captured.fileName).toBe('Scène sans titre.png');
  expect({ width: captured.width, height: captured.height }).toEqual(double);

  // The same picture as the capture at the size of the viewport, only sharper: brought
  // back to that size, it is the ×1 file within the rounding of the downscale.
  const single = await capture(page, canvas);
  expect({ width: single.width, height: single.height }).toEqual(size);
  const reduced = await page.evaluate(
    async ({ base64, width, height }) => {
      // Decoded from the bytes rather than through an image address: the Content Security
      // Policy of the application allows no `data:` image.
      const png = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
      const target = document.createElement('canvas');
      target.width = width;
      target.height = height;
      const context = target.getContext('2d');
      if (context === null) throw new Error('No 2D canvas context to scale a PNG.');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => {
        target.toBlob(resolve, 'image/png');
      });
      if (blob === null) throw new Error('The scaled image could not be encoded.');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { base64: captured.bytes.toString('base64'), ...size },
  );
  const difference = await compareImages(
    page,
    single.bytes,
    Buffer.from(reduced, 'base64'),
    SCREENSHOT_TOLERANCE,
  );
  expect(difference.sameSize).toBe(true);
  // Only edges may differ (the sampling of a finer image), never whole areas.
  expect(difference.changed).toBeLessThan((size.width * size.height) / 100);

  // The view is left as it was, in the editing view.
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, edit, true);
});

test('the switch of the preview shows its label from 1440 px, and the top bar never scrolls sideways', async ({
  page,
}) => {
  await openEditor(page);
  const label = previewSwitch(page).getByText('Aperçu maquette');
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(() => {
      const bar = document.querySelector('header');
      if (bar === null) throw new Error('No top bar.');
      return {
        page: document.documentElement.scrollWidth - window.innerWidth,
        bar: bar.scrollWidth - bar.clientWidth,
      };
    });
    expect(overflow, `${String(width)} px`).toEqual({ page: 0, bar: 0 });
    const shown = await label.evaluate(
      (element) => element.getBoundingClientRect().width,
    );
    if (width < 1440) expect(shown, `${String(width)} px`).toBeLessThanOrEqual(1);
    else expect(shown, `${String(width)} px`).toBeGreaterThan(50);
  }
  // Below 1440 px, the name of the switch stays its accessible name.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(previewSwitch(page)).toBeVisible();
});

for (const { title, simulate, reason } of PREVIEW_FAILURES) {
  test(`when ${title}, a message says the preview is unavailable, the switch is disabled and editing goes on`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(simulate);
    const canvas = await openEditor(page);
    const { center, away } = await viewportPoints(canvas);
    await page.mouse.move(away.x, away.y);
    const edit = await canvas.screenshot();
    const toggle = previewSwitch(page);
    // Nothing is probed, hence nothing announced, before the preview is asked for.
    await expect(toggle).not.toHaveAttribute('aria-disabled');
    await expect(message(page, 'Aperçu maquette indisponible')).toHaveCount(0);

    await clickPreviewSwitch(page, canvas);

    await expect(
      message(
        page,
        `Aperçu maquette indisponible : ${reason}. Le mode édition reste utilisable.`,
      ),
    ).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toHaveAccessibleDescription(
      `Aperçu maquette · Indisponible : ${reason}`,
    );

    // Asking again does nothing more: one message, still the editing view.
    await clickPreviewSwitch(page, canvas, true);
    await expect(message(page, 'Aperçu maquette indisponible :')).toHaveCount(1);
    await expectCanvas(canvas, edit, true);

    // The capture falls back on the editing view, without the grid, and says so.
    const size = await bufferSize(canvas);
    const captured = await capture(
      page,
      canvas,
      `« Scène sans titre.png » capturé en rendu d'édition · ${String(size.width)} × ${String(size.height)} px. Aperçu maquette indisponible : ${reason}.`,
    );
    expect({ width: captured.width, height: captured.height }).toEqual(size);
    expect(await centerContrast(page, edit)).toBeGreaterThan(8);
    expect(await centerContrast(page, captured.bytes)).toBeLessThan(4);
    await expectCanvas(canvas, edit, true);

    // Editing is untouched.
    await clickAndLeave(page, center, away);
    await expect(page.getByRole('contentinfo')).toContainText('· 1 voxel');
    await expectCanvas(canvas, edit, false);
    await page.keyboard.press('Control+z');
    await expectCanvas(canvas, edit, true);
    expect(errors).toEqual([]);
  });
}
