/**
 * Acceptance tests of F9 (maquette preview and PNG capture), written from the outside, on
 * the production build, through the editor interface only: the switch of the top bar, the
 * "Capture PNG" button and the menu of sizes beside it.
 *
 * The three scenarios of the plan are F9.1 (the preview shows the table, soft shadows,
 * ambient occlusion and bevel, and editing goes on), F9.2 (the capture downloads a PNG of
 * the viewport without the interface) and F9.3 (when the preview cannot start, a message
 * says so and the editing view stays usable). The other tests push further: round trips
 * between the two views, every tool and undo in the preview, the step replay (a hidden
 * voxel leaves neither shadow nor trace), captures made from the editing view, during a
 * replay, with a mirror plane on screen, after a resize, at twice the size and twice in a
 * row, the name and the content of the file, simulated failures of the preview, the
 * keyboard, and the layout of the top bar at 1024, 1280, 1440 and 1600 px.
 *
 * Pictures are decoded here, in Node, from the PNG files themselves (screenshots of the
 * canvas and files the application downloads), with no help from the application code.
 * Hand-made scenes come from `acceptance-support.ts`. The pictures looked at while
 * writing these tests are kept in `tests/evidence/f9/`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test';

import {
  answerConfirmations,
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  type FileVoxel,
  type ProjectFileOptions,
  type Rgba,
} from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints, type PagePoint } from './support';

/**
 * Time every assertion and poll waits for, in milliseconds. The suite runs Chromium with a
 * software renderer, and several test files run at once: a frame of the preview, a
 * download or the start of the preview can take many seconds, where the default of five
 * would make the tests fail for want of patience, not for a fault.
 */
const ASSERTION_TIMEOUT_MS = 60_000;

const expect = baseExpect.configure({ timeout: ASSERTION_TIMEOUT_MS });

/** Folder of the pictures kept as proof. */
const EVIDENCE = 'tests/evidence/f9';

/**
 * Window of every test: the reference size of the verification, where the canvas is
 * 928 × 656 CSS pixels (the coordinates of the measures below depend on it).
 */
const WINDOW = { width: 1280, height: 800 };

/**
 * Time allowed to the tests that draw the preview many times, in milliseconds. The suite
 * runs Chromium with a software renderer, where each frame of the preview takes a
 * noticeable fraction of a second.
 */
const PREVIEW_TEST_TIMEOUT_MS = 180_000;

/**
 * Largest difference accepted between two renders of what should be the same picture, in
 * levels of a color channel out of 255: rounding in the lighting moves a pixel by a level
 * or two, a missing shadow or occlusion moves many pixels by tens of levels.
 */
const SAME_PICTURE_TOLERANCE = 3;

/**
 * Largest difference accepted between a screenshot of the canvas and the PNG file the
 * application captures from it, in levels out of 255: a screenshot goes through the
 * compositor of the browser, which moves the pixels along the edges by a few levels.
 */
const SCREENSHOT_TOLERANCE = 8;

/**
 * Number of pixels, out of the 600 000 of the viewport, that may differ by more than
 * {@link SCREENSHOT_TOLERANCE} between a screenshot and the file: with the software
 * renderer, a few dozen pixels along the sharpest diagonal edges (a red wall against a
 * dark one) move by 9 to 11 levels in the screenshot (29 measured, none with the graphics
 * card). A grid, a cursor, a hint or a shadow that does not belong in the file changes
 * thousands.
 */
const SCREENSHOT_EDGE_NOISE = 150;

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The twelve bytes of the last chunk of a PNG file: length 0, "IEND", its checksum. */
const PNG_END = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

test.use({ viewport: WINDOW });

// ---------------------------------------------------------------------------------------
// Pictures
// ---------------------------------------------------------------------------------------

/** A decoded picture: 8-bit RGBA pixels, row by row. */
interface Raster {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

/** A rectangle of a picture, in pixels; `right` and `bottom` are excluded. */
interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Decodes a PNG file made of 8-bit RGB or RGBA pixels, which is what a canvas capture and
 * a screenshot of Chromium are.
 *
 * @param png - Content of the file.
 * @returns The picture.
 * @throws Error when the file is not such a PNG.
 */
function decodePng(png: Buffer): Raster {
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG file: bad signature.');
  }
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  for (let offset = PNG_SIGNATURE.length; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colorType, , , interlace] = [
        body[8],
        body[9],
        body[10],
        body[11],
        body[12],
      ];
      if (depth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error('Unsupported PNG: 8-bit RGB or RGBA without interlacing only.');
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      data.push(body);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const line = new Uint8Array(stride);
    for (let i = 0; i < stride; i += 1) {
      const value = raw[y * (stride + 1) + 1 + i] ?? 0;
      const left = i >= channels ? (line[i - channels] ?? 0) : 0;
      const up = previous[i] ?? 0;
      const upLeft = i >= channels ? (previous[i - channels] ?? 0) : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predicted =
          toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      line[i] = (value + predicted) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < 3; c += 1) {
        pixels[(y * width + x) * 4 + c] = line[x * channels + c] ?? 0;
      }
      pixels[(y * width + x) * 4 + 3] =
        channels === 4 ? (line[x * channels + 3] ?? 0) : 255;
    }
    previous = line;
  }
  return { width, height, pixels };
}

/**
 * Reads one channel of one pixel.
 *
 * @param picture - Picture to read.
 * @param x - Column.
 * @param y - Row.
 * @param channel - 0 red, 1 green, 2 blue, 3 alpha.
 * @returns The value, 0 to 255.
 */
function channelAt(picture: Raster, x: number, y: number, channel: number): number {
  return picture.pixels[(y * picture.width + x) * 4 + channel] ?? 0;
}

/**
 * Brightness of a pixel: the mean of its three color channels.
 *
 * @param picture - Picture to read.
 * @param x - Column.
 * @param y - Row.
 * @returns The brightness, 0 to 255.
 */
function brightnessAt(picture: Raster, x: number, y: number): number {
  return (
    (channelAt(picture, x, y, 0) +
      channelAt(picture, x, y, 1) +
      channelAt(picture, x, y, 2)) /
    3
  );
}

/**
 * Largest difference between the color channels of one pixel in two pictures.
 *
 * @param first - First picture.
 * @param second - Second picture, of the same size.
 * @param x - Column.
 * @param y - Row.
 * @returns The difference, in levels, 0 to 255.
 */
function pixelDifference(first: Raster, second: Raster, x: number, y: number): number {
  let largest = 0;
  for (let c = 0; c < 3; c += 1) {
    largest = Math.max(
      largest,
      Math.abs(channelAt(first, x, y, c) - channelAt(second, x, y, c)),
    );
  }
  return largest;
}

/** What differs between two pictures. */
interface PictureDifference {
  /** Whether both pictures have the same size; the other fields are meaningless if not. */
  readonly sameSize: boolean;
  /** Largest difference of a channel of one pixel, in levels. */
  readonly largest: number;
  /** Number of pixels that differ by more than the tolerance. */
  readonly changed: number;
}

/**
 * Compares two PNG files pixel by pixel.
 *
 * @param first - First PNG file.
 * @param second - Second PNG file.
 * @param tolerance - Difference of a channel, in levels, up to which two pixels count as
 *   the same.
 * @param ignored - Pixels of this rectangle are left out of the count, when given.
 * @returns What differs.
 */
function comparePictures(
  first: Buffer,
  second: Buffer,
  tolerance = 0,
  ignored: PixelBox | null = null,
): PictureDifference {
  const a = decodePng(first);
  const b = decodePng(second);
  if (a.width !== b.width || a.height !== b.height) {
    return { sameSize: false, largest: 255, changed: a.width * a.height };
  }
  let largest = 0;
  let changed = 0;
  for (let y = 0; y < a.height; y += 1) {
    for (let x = 0; x < a.width; x += 1) {
      if (
        ignored !== null &&
        x >= ignored.left &&
        x < ignored.right &&
        y >= ignored.top &&
        y < ignored.bottom
      ) {
        continue;
      }
      const difference = pixelDifference(a, b, x, y);
      largest = Math.max(largest, difference);
      if (difference > tolerance) changed += 1;
    }
  }
  return { sameSize: true, largest, changed };
}

/** Brightness figures of a rectangle of a picture. */
interface RegionFigures {
  /** Mean brightness, 0 to 255. */
  readonly mean: number;
  /** Lightest minus darkest brightness, in levels. */
  readonly spread: number;
  /** Number of different RGB colors. */
  readonly colors: number;
}

/**
 * Measures a rectangle of a picture.
 *
 * @param png - PNG file.
 * @param box - Rectangle to measure.
 * @returns Its mean brightness, its spread and its number of different colors.
 */
function measureRegion(png: Buffer, box: PixelBox): RegionFigures {
  const picture = decodePng(png);
  let total = 0;
  let count = 0;
  let darkest = 255;
  let lightest = 0;
  const colors = new Set<number>();
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const brightness = brightnessAt(picture, x, y);
      total += brightness;
      count += 1;
      darkest = Math.min(darkest, brightness);
      lightest = Math.max(lightest, brightness);
      colors.add(
        (channelAt(picture, x, y, 0) << 16) |
          (channelAt(picture, x, y, 1) << 8) |
          channelAt(picture, x, y, 2),
      );
    }
  }
  return { mean: total / count, spread: lightest - darkest, colors: colors.size };
}

/**
 * Measures the brightness variation in the middle of a picture: the difference between
 * its lightest and its darkest pixel in a square around the center. On the empty table,
 * that square holds grid lines in the editing view and plain wood in the preview.
 *
 * @param png - PNG file.
 * @returns The difference, in levels of the mean of the three channels.
 */
function centerSpread(png: Buffer): number {
  /** Half the side of the measured square, in pixels: wide enough to hold a grid line. */
  const reach = 12;
  const picture = decodePng(png);
  const cx = Math.floor(picture.width / 2);
  const cy = Math.floor(picture.height / 2);
  return measureRegion(png, {
    left: cx - reach,
    top: cy - reach,
    right: cx + reach,
    bottom: cy + reach,
  }).spread;
}

/**
 * Measures how wide the passage from dark to light is along a row of a picture that
 * crosses one edge: the number of pixels that are neither near the darkest level of the
 * row nor near the lightest.
 *
 * @param png - PNG file.
 * @param row - Row to read.
 * @param span - Columns to read, `to` excluded.
 * @returns The number of pixels in between, which is the width of the edge.
 */
function transitionWidth(
  png: Buffer,
  row: number,
  span: { readonly from: number; readonly to: number },
): number {
  const picture = decodePng(png);
  const levels: number[] = [];
  for (let x = span.from; x < span.to; x += 1) levels.push(brightnessAt(picture, x, row));
  const darkest = Math.min(...levels);
  const lightest = Math.max(...levels);
  const tenth = (lightest - darkest) / 10;
  return levels.filter((level) => level > darkest + tenth && level < lightest - tenth)
    .length;
}

/** What a model adds to the picture of an empty table, in the preview. */
interface CastFigures {
  /** Pixels outside the silhouette of the model that it darkens: its shadow and contact. */
  readonly darkened: number;
  /** Darkest share of the lit table that remains in the shadow, 0 (black) to 1. */
  readonly deepest: number;
  /** Darkened pixels whose darkening is partial: the soft edge of the shadow. */
  readonly partial: number;
  /** Pixels of the table that the model brightens: there must be none. */
  readonly brightened: number;
}

/**
 * Measures the grain of a rectangle of a picture: how far, on average, a pixel is from the
 * mean of the nine pixels around it (itself included), in levels of brightness. A smooth
 * gradient or a plain area is near 0; a dither pattern is well above 1.
 *
 * @param png - PNG file.
 * @param box - Rectangle to measure; its border pixels are only used as neighbors.
 * @returns The mean deviation, in levels.
 */
function measureGrain(png: Buffer, box: PixelBox): number {
  const picture = decodePng(png);
  let total = 0;
  let count = 0;
  for (let y = box.top + 1; y < box.bottom - 1; y += 1) {
    for (let x = box.left + 1; x < box.right - 1; x += 1) {
      let around = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1)
          around += brightnessAt(picture, x + dx, y + dy);
      }
      total += Math.abs(brightnessAt(picture, x, y) - around / 9);
      count += 1;
    }
  }
  return total / count;
}

/**
 * Measures the shadow a model casts, from four pictures taken with the same camera: the
 * scene and the empty table in the editing view (which shows no shadow, so that their
 * difference is the silhouette of the model) and in the preview.
 *
 * @param pictures - The four PNG files.
 * @returns The figures of the shadow.
 */
function measureCast(pictures: {
  readonly editScene: Buffer;
  readonly editEmpty: Buffer;
  readonly previewScene: Buffer;
  readonly previewEmpty: Buffer;
}): CastFigures {
  /** Pixels added around the silhouette, where the edges of the model blur. */
  const margin = 3;
  /** Brightness change, in levels, from which a pixel counts as changed. */
  const threshold = 4;
  const editScene = decodePng(pictures.editScene);
  const editEmpty = decodePng(pictures.editEmpty);
  const previewScene = decodePng(pictures.previewScene);
  const previewEmpty = decodePng(pictures.previewEmpty);
  const { width, height } = editScene;
  const silhouette = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixelDifference(editScene, editEmpty, x, y) <= threshold) continue;
      for (let dy = -margin; dy <= margin; dy += 1) {
        for (let dx = -margin; dx <= margin; dx += 1) {
          const sx = x + dx;
          const sy = y + dy;
          if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
            silhouette[sy * width + sx] = 1;
          }
        }
      }
    }
  }
  const ratios: number[] = [];
  let brightened = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((silhouette[y * width + x] ?? 0) === 1) continue;
      const lit = brightnessAt(previewEmpty, x, y);
      const now = brightnessAt(previewScene, x, y);
      if (now - lit > threshold) brightened += 1;
      else if (lit - now > threshold) ratios.push(now / lit);
    }
  }
  const sorted = [...ratios].sort((a, b) => a - b);
  // The shadow proper is where the table is darkest: its level is the median of the
  // darkest fifth of the darkened pixels, which ignores the odd dark pixel at a contact.
  const deepest = sorted.length === 0 ? 1 : (sorted[Math.floor(sorted.length / 10)] ?? 1);
  const partial = ratios.filter(
    (ratio) => ratio > deepest + 0.05 && ratio < 1 - threshold / 255 - 0.02,
  ).length;
  return { darkened: ratios.length, deepest, partial, brightened };
}

// ---------------------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------------------

/** Colors of the hand-made scenes, by palette index. */
const SCENE_COLORS: Readonly<Record<number, Rgba>> = {
  44: [200, 160, 90, 255],
  20: [190, 70, 60, 255],
  200: [60, 110, 190, 255],
  153: [80, 170, 90, 255],
};

/**
 * Removes the voxels written twice at the same place.
 *
 * @param voxels - Voxels to filter.
 * @returns The voxels, the first of each place kept.
 */
function unique(voxels: readonly FileVoxel[]): FileVoxel[] {
  const seen = new Set<string>();
  return voxels.filter(({ x, y, z }) => {
    const key = `${String(x)},${String(y)},${String(z)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * An open box of three walls on a slab, a column in it and a block floating above: three
 * build steps. The column and the block cast shadows on the walls, the slab and the
 * table; the walls and the column leave contact occlusion where they meet the slab.
 *
 * @param lastStep - Keep the voxels of the steps up to this one (3 for the whole scene).
 * @returns The voxels.
 */
function houseVoxels(lastStep = 3): FileVoxel[] {
  const voxels: FileVoxel[] = [];
  for (let x = 3; x < 13; x += 1) {
    for (let z = 3; z < 13; z += 1) voxels.push({ x, y: 0, z, color: 44, step: 1 });
  }
  for (let y = 1; y < 5; y += 1) {
    for (let i = 3; i < 13; i += 1) {
      voxels.push({ x: i, y, z: 3, color: 20, step: 2 });
      voxels.push({ x: i, y, z: 12, color: 20, step: 2 });
      voxels.push({ x: 3, y, z: i, color: 20, step: 2 });
    }
  }
  for (let y = 1; y < 8; y += 1) {
    for (const [x, z] of [
      [7, 7],
      [8, 7],
      [7, 8],
      [8, 8],
    ] as const) {
      voxels.push({ x, y, z, color: 200, step: 3 });
    }
  }
  for (let x = 9; x < 12; x += 1) {
    for (let z = 5; z < 8; z += 1) voxels.push({ x, y: 9, z, color: 153, step: 3 });
  }
  return unique(voxels).filter((voxel) => voxel.step <= lastStep);
}

/**
 * A flat slab with two tall walls standing on it, forming a corner on the side away from
 * the camera: the slab top is a flat area for the bevel, the foot of the wall facing the
 * camera is lit and gets occlusion but no shadow, and the other wall throws a long shadow
 * on the table.
 *
 * @returns The voxels, two steps.
 */
function cornerVoxels(): FileVoxel[] {
  const voxels: FileVoxel[] = [];
  for (let x = 4; x < 12; x += 1) {
    for (let z = 4; z < 12; z += 1) voxels.push({ x, y: 0, z, color: 44, step: 1 });
  }
  for (let y = 1; y < 6; y += 1) {
    for (let i = 4; i < 12; i += 1) {
      voxels.push({ x: i, y, z: 4, color: 20, step: 2 });
      voxels.push({ x: 11, y, z: i, color: 20, step: 2 });
    }
  }
  return unique(voxels);
}

/**
 * Opens a hand-made scene through the "Ouvrir" button and waits for it to be shown.
 *
 * @param page - Page of the test, with the editor open. The scene it holds must have no
 *   unsaved change, or the confirmation must be answered beforehand.
 * @param options - Content of the file.
 * @param summary - Text the footer shows once the scene is open, for example
 *   "Étape 3 / 3".
 */
async function openScene(
  page: Page,
  options: ProjectFileOptions,
  summary: string,
): Promise<void> {
  await openProjectBytes(page, projectFile({ colors: SCENE_COLORS, ...options }));
  await expectFooter(page, summary);
}

// ---------------------------------------------------------------------------------------
// Driving the interface
// ---------------------------------------------------------------------------------------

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
 * Waits until the canvas shows exactly a previous screenshot, or something else.
 *
 * @param canvas - The canvas of the viewport.
 * @param reference - Screenshot to compare with.
 * @param same - `true` to wait for an identical image, `false` for a different one.
 */
async function expectCanvas(
  canvas: Locator,
  reference: Buffer,
  same: boolean,
): Promise<void> {
  await expect.poll(async () => (await canvas.screenshot()).equals(reference)).toBe(same);
}

/** A message the interface showed, as it was when it appeared. */
interface RecordedNotice {
  /** Text of the message. */
  readonly text: string;
  /**
   * How far the text runs out of the box of the message on the right, in CSS pixels:
   * 0 or less when it stays inside.
   */
  readonly overflow: number;
}

/**
 * Starts recording every message the interface shows, from now on. A success message only
 * stays four seconds, which a test that has other things to wait for can miss.
 *
 * @param page - Page of the test, with the editor open.
 */
async function recordNotices(page: Page): Promise<void> {
  await page.evaluate(() => {
    const records: RecordedNotice[] = [];
    Reflect.set(window, 'recordedNotices', records);
    new MutationObserver(() => {
      for (const element of document.querySelectorAll('[role=status], [role=alert]')) {
        const text = element.textContent;
        if (text === '' || records.some((record) => record.text === text)) continue;
        const box = element.closest('.toast')?.getBoundingClientRect();
        records.push({
          text,
          overflow:
            box === undefined ? 0 : element.getBoundingClientRect().right - box.right,
        });
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

/**
 * Waits for a message recorded by {@link recordNotices}, even if it has gone since.
 *
 * @param page - Page of the test.
 * @param fragment - Text the message must contain.
 * @returns The first such message.
 */
async function recordedNotice(page: Page, fragment: string): Promise<RecordedNotice> {
  let found: RecordedNotice | undefined;
  await expect
    .poll(async () => {
      const records = await page.evaluate(
        () => Reflect.get(window, 'recordedNotices') as RecordedNotice[],
      );
      found = records.find((record) => record.text.includes(fragment));
      return found !== undefined;
    })
    .toBe(true);
  if (found === undefined) throw new Error(`No message contains "${fragment}".`);
  return found;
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
 * Flips the switch of the preview with the mouse, then takes the pointer and the focus
 * away from it: its tooltip is drawn over the top of the canvas.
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
 * Shows the preview and waits until the canvas has changed and settled.
 *
 * @param page - Page of the test, in the editing view.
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
 * Shows the editing view again and waits until the canvas has changed and settled.
 *
 * @param page - Page of the test, in the preview.
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot of the editing view, pointer away from the scene.
 */
async function showEdit(page: Page, canvas: Locator): Promise<Buffer> {
  const preview = await canvas.screenshot();
  await clickPreviewSwitch(page, canvas);
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, preview, false);
  return settledScreenshot(canvas);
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

/**
 * Checks that bytes are a well-formed PNG file and reads its size.
 *
 * @param fileName - Name the file was downloaded under.
 * @param bytes - Content of the file.
 * @returns The file, with the size its header declares.
 */
function readPngFile(fileName: string, bytes: Buffer): CapturedFile {
  expect(bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
  // The header chunk follows the signature: length 13, "IHDR", width, height.
  expect(bytes.readUInt32BE(8)).toBe(13);
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  expect(bytes.subarray(bytes.length - PNG_END.length).equals(PNG_END)).toBe(true);
  return {
    fileName,
    bytes,
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

/**
 * Clicks "Capture PNG", or a size of its menu, and reads the downloaded file.
 *
 * @param page - Page of the test.
 * @param size - `viewport` for the button itself, `double` for "×2" in the menu beside it.
 * @returns The file, checked to be a well-formed PNG.
 */
async function capture(
  page: Page,
  size: 'viewport' | 'double' = 'viewport',
): Promise<CapturedFile> {
  const downloading = page.waitForEvent('download');
  if (size === 'viewport') {
    await page.getByRole('button', { name: 'Capture PNG' }).click();
  } else {
    await page.getByRole('button', { name: 'Taille de la capture' }).click();
    await page.getByRole('menuitem', { name: '×2 · double taille' }).click();
  }
  const download = await downloading;
  return readPngFile(download.suggestedFilename(), await readFile(await download.path()));
}

/**
 * Keeps a screenshot of the whole page with its messages, which `openEditor` hides so
 * that canvas screenshots stay comparable, then hides them again.
 *
 * @param page - Page of the test, with the editor open.
 * @param path - Where to write the screenshot.
 */
async function keepPageWithMessages(page: Page, path: string): Promise<void> {
  const style = await page.addStyleTag({
    content: '.toast-region { visibility: visible !important; }',
  });
  await page.screenshot({ path });
  await style.evaluate((element) => {
    if (element instanceof Element) element.remove();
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

/**
 * The messages the interface shows now, whatever their kind.
 *
 * @param page - Page of the test.
 * @returns The texts of the messages and alerts, oldest first.
 */
async function notices(page: Page): Promise<string[]> {
  return page
    .getByRole('status', { includeHidden: true })
    .or(page.getByRole('alert', { includeHidden: true }))
    .allTextContents();
}

/**
 * Collects the errors the page throws, so that a test can check there were none.
 *
 * @param page - Page of the test.
 * @returns The messages; the array fills up as errors happen.
 */
function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

// ---------------------------------------------------------------------------------------
// F9.1 — the maquette preview
// ---------------------------------------------------------------------------------------

test('F9.1 a scene built with the mouse over three steps is shown as a maquette, and editing goes on once back in the editing view', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const footer = page.getByRole('contentinfo');

  // Step 1: a slab dragged with the Boîte tool.
  await page.getByRole('gridcell', { name: /^Couleur 44,/ }).click();
  await page.getByRole('button', { name: 'Boîte' }).click();
  await drag(
    page,
    { x: center.x - 120, y: center.y + 60 },
    { x: center.x - 40, y: center.y + 110 },
    away,
  );
  await expect(footer).not.toContainText('· 0 voxel');
  // Steps 2 and 3: voxels laid with Ajouter along one line of sight, a color per step.
  await page.getByRole('button', { name: 'Ajouter' }).click();
  for (const color of [20, 200]) {
    await canvas.focus();
    await page.keyboard.press('n');
    await page
      .getByRole('gridcell', { name: new RegExp(`^Couleur ${String(color)},`) })
      .click();
    await clickAndLeave(page, center, away);
    await clickAndLeave(page, center, away);
  }
  await expectFooter(page, 'Étape 3 / 3');
  await canvas.focus();
  const edit = await settledScreenshot(canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-1-mouse-scene-edit.png` });

  // Activating the preview changes the picture, not the interface around it.
  const preview = await showPreview(page, canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-1-mouse-scene-preview.png` });
  expect(comparePictures(edit, preview, SAME_PICTURE_TOLERANCE).changed).toBeGreaterThan(
    5000,
  );
  await expect(page.getByRole('listbox', { name: 'Étapes' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: /^Couleur 20,/ })).toBeVisible();
  await expect(footer).toContainText('Étape 3 / 3');
  expect(await notices(page)).not.toContainEqual(expect.stringContaining('indisponible'));

  // Back to the editing view: exactly the picture of before.
  await showEdit(page, canvas);
  await expectCanvas(canvas, edit, true);

  // Editing resumes: a voxel laid in the editing view shows in the preview as well.
  const before = await footer.textContent();
  await clickAndLeave(page, center, away);
  await expect(footer).not.toHaveText(before ?? '');
  await canvas.focus();
  await expectCanvas(canvas, edit, false);
  const editMore = await settledScreenshot(canvas);
  const previewMore = await showPreview(page, canvas);
  expect(
    comparePictures(preview, previewMore, SAME_PICTURE_TOLERANCE).changed,
  ).toBeGreaterThan(20);
  await showEdit(page, canvas);
  await expectCanvas(canvas, editMore, true);
  expect(errors).toEqual([]);
});

test('F9.1b the preview shows an even table, a soft shadow, occlusion at the foot of the walls and a bevel between voxels', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { voxels: cornerVoxels() }, 'Étape 2 / 2');
  await page.mouse.move(away.x, away.y);
  const editScene = await settledScreenshot(canvas);
  const previewScene = await showPreview(page, canvas);
  await canvas.screenshot({ path: `${EVIDENCE}/f9-1b-corner-preview.png` });
  await canvas.screenshot({ path: `${EVIDENCE}/f9-1b-corner-edit-reference.png` });
  await page.screenshot({ path: `${EVIDENCE}/f9-1b-corner-page.png` });

  // The same camera on the empty table, in both views.
  await openScene(page, { voxels: [] }, 'Étape 1 / 1 · 0 voxel');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const previewEmpty = await settledScreenshot(canvas);
  const editEmpty = await showEdit(page, canvas);

  // The table: grid lines in the editing view, plain wood in the preview, and the
  // backdrop above it fades without a seam.
  expect(centerSpread(editEmpty)).toBeGreaterThan(8);
  expect(centerSpread(previewEmpty)).toBeLessThan(4);
  const empty = decodePng(previewEmpty);
  for (let y = 1; y < 130; y += 1) {
    expect(
      Math.abs(brightnessAt(empty, 464, y) - brightnessAt(empty, 464, y - 1)),
      `backdrop, row ${String(y)}`,
    ).toBeLessThan(4);
  }

  // The shadow: present, soft (partly darkened edges, not black), and confined to the
  // neighborhood of the model: the far left of the picture is the empty table.
  const cast = measureCast({ editScene, editEmpty, previewScene, previewEmpty });
  expect(cast.darkened).toBeGreaterThan(3000);
  expect(cast.deepest).toBeGreaterThan(0.45);
  expect(cast.deepest).toBeLessThan(0.9);
  expect(cast.partial).toBeGreaterThan(300);
  expect(cast.brightened).toBe(0);
  // Across the edge of the shadow of the tall wall, the table goes from dark to light over
  // several pixels: a hard edge is a pixel or two, a smear is dozens.
  for (const row of [440, 470]) {
    const width = transitionWidth(previewScene, row, { from: 650, to: 800 });
    expect(width, `edge of the shadow, row ${String(row)}`).toBeGreaterThanOrEqual(4);
    expect(width, `edge of the shadow, row ${String(row)}`).toBeLessThanOrEqual(16);
  }
  const farLeft: PixelBox = { left: 0, top: 0, right: 250, bottom: 656 };
  const scene = decodePng(previewScene);
  for (let y = farLeft.top; y < farLeft.bottom; y += 7) {
    for (let x = farLeft.left; x < farLeft.right; x += 3) {
      expect(
        pixelDifference(scene, empty, x, y),
        `table at ${String(x)},${String(y)}`,
      ).toBeLessThanOrEqual(SAME_PICTURE_TOLERANCE);
    }
  }

  // The bevel: on the flat top of the slab, the editing view is one flat color and the
  // preview shows the joints between the voxels.
  const slabTop: PixelBox = { left: 345, top: 415, right: 375, bottom: 435 };
  expect(measureRegion(editScene, slabTop).colors).toBeLessThanOrEqual(2);
  expect(measureRegion(previewScene, slabTop).colors).toBeGreaterThanOrEqual(6);

  // The occlusion: the wall facing the camera is lit and in no shadow, yet it darkens
  // toward its foot; in the editing view it is nearly even.
  const wallFoot: PixelBox = { left: 436, top: 334, right: 458, bottom: 341 };
  const wallMiddle: PixelBox = { left: 436, top: 313, right: 458, bottom: 320 };
  const darkening = (png: Buffer): number =>
    measureRegion(png, wallFoot).mean / measureRegion(png, wallMiddle).mean;
  expect(darkening(previewScene)).toBeLessThan(darkening(editScene) - 0.05);
  expect(errors).toEqual([]);
});

test('F9.1c switching back and forth, with the mouse and the keyboard, always gives the same two pictures', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  const edit = await settledScreenshot(canvas);
  const preview = await showPreview(page, canvas);
  await showEdit(page, canvas);
  await expectCanvas(canvas, edit, true);

  const toggle = previewSwitch(page);
  for (let round = 0; round < 6; round += 1) {
    // Space, Enter and the mouse, in turn.
    await toggle.focus();
    if (round % 3 === 0) await page.keyboard.press('Space');
    else if (round % 3 === 1) await page.keyboard.press('Enter');
    else await toggle.click();
    await page.mouse.move(away.x, away.y);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await canvas.focus();
    await expectCanvas(canvas, preview, true);

    await toggle.focus();
    if (round % 3 === 0) await page.keyboard.press('Enter');
    else if (round % 3 === 1) await toggle.click();
    else await page.keyboard.press('Space');
    await page.mouse.move(away.x, away.y);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await canvas.focus();
    await expectCanvas(canvas, edit, true);
  }
  expect(await notices(page)).not.toContainEqual(expect.stringContaining('indisponible'));
  expect(errors).toEqual([]);
});

test('F9.1d every tool edits the scene while the preview is shown, undo and redo included, and the picture follows', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const footer = page.getByRole('contentinfo');
  await page.mouse.move(away.x, away.y);
  const empty = await showPreview(page, canvas);

  // Ajouter, twice along the same line of sight.
  await clickAndLeave(page, center, away);
  await expect(footer).toContainText('· 1 voxel');
  await canvas.focus();
  await expectCanvas(canvas, empty, false);
  const one = await settledScreenshot(canvas);
  await clickAndLeave(page, center, away);
  await expect(footer).toContainText('· 2 voxels');
  await canvas.focus();
  await expectCanvas(canvas, one, false);
  const two = await settledScreenshot(canvas);

  // Supprimer takes the second one away: the picture of one voxel again.
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await clickAndLeave(page, center, away);
  await expect(footer).toContainText('· 1 voxel');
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
  await expect(footer).toContainText('· 1 voxel');

  // Boîte, dragged on the table away from the voxel.
  await page.getByRole('button', { name: 'Boîte' }).click();
  await drag(
    page,
    { x: center.x - 120, y: center.y + 60 },
    { x: center.x - 40, y: center.y + 110 },
    away,
  );
  await expect(footer).not.toContainText('· 1 voxel');
  await canvas.focus();
  await expectCanvas(canvas, painted, false);
  const boxed = await settledScreenshot(canvas);
  const boxedCount = await footer.textContent();

  // Remplissage of the painted voxel with a third color.
  await page.getByRole('gridcell', { name: /^Couleur 120,/ }).click();
  await page.getByRole('button', { name: 'Remplissage' }).click();
  await clickAndLeave(page, center, away);
  await canvas.focus();
  await expectCanvas(canvas, boxed, false);
  const filled = await settledScreenshot(canvas);
  await expect(footer).toHaveText(boxedCount ?? '');

  // Symétrie: its mirror plane shows over the preview, and goes away with the toggle.
  await page.keyboard.press('s');
  await expect(page.getByRole('button', { name: 'Symétrie : X' })).toBeVisible();
  await expectCanvas(canvas, filled, false);
  await page.keyboard.press('s');
  await expectCanvas(canvas, filled, true);

  // Annuler back to the empty table, then Rétablir back to the last picture.
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Control+z');
  await expectCanvas(canvas, one, true);
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Control+z');
  await expect(footer).toContainText('· 0 voxel');
  await expectCanvas(canvas, empty, true);
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  for (let press = 0; press < 6; press += 1) await page.keyboard.press('Control+y');
  await expect(footer).toHaveText(boxedCount ?? '');
  await expectCanvas(canvas, filled, true);
  await page.screenshot({ path: `${EVIDENCE}/f9-1d-tools-in-preview.png` });
  expect(errors).toEqual([]);
});

/**
 * KNOWN FAULT. On a 256-voxel grid, the soft edge of the shadow of a small model is drawn
 * as a regular dither of dots, visible at the size of the screen and plain in a ×2
 * capture, and the penumbra on a lit inner wall is stippled the same way. The shadow map
 * covers the whole grid, so a small model gets few texels and the filter radius, in
 * texels, spreads over most of a voxel. On a 16-voxel grid the same edge is smooth (grain
 * 0.3 level, against 2.2 here). Fix in `render-config.ts` / `shadow-frustum.ts` (frame
 * the shadow on the voxels, not on the grid) or by a smoother filter.
 */
test.fail(
  'F9.1f the soft edge of the shadow of a small model on a 256-voxel grid is smooth, without a dither pattern',
  async ({ page }) => {
    test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
    const canvas = await openEditor(page);
    const { away } = await viewportPoints(canvas);
    // A hollow tower of 6 × 6 × 6 voxels in the middle of the grid.
    const tower: FileVoxel[] = [];
    for (let y = 0; y < 6; y += 1) {
      for (let x = 120; x < 126; x += 1) {
        for (let z = 120; z < 126; z += 1) {
          if (y === 0 || x === 120 || x === 125 || z === 120 || z === 125) {
            tower.push({ x, y, z, color: 20, step: 1 });
          }
        }
      }
    }
    await openScene(
      page,
      { size: { x: 256, y: 64, z: 256 }, voxels: tower },
      'Étape 1 / 1',
    );
    await page.mouse.move(away.x, away.y);
    await showPreview(page, canvas);
    // Close in on the tower with the keyboard, then capture it at twice the size.
    for (let press = 0; press < 18; press += 1) await page.keyboard.press('+');
    await page.mouse.move(away.x, away.y);
    await settledScreenshot(canvas);
    const file = await capture(page, 'double');
    await writeFile(`${EVIDENCE}/f9-1f-grid-256-capture-x2.png`, file.bytes);
    // The edge of the shadow, to the right of the tower, in the ×2 file.
    const penumbra: PixelBox = { left: 1100, top: 1060, right: 1300, bottom: 1220 };
    expect(measureGrain(file.bytes, penumbra)).toBeLessThan(1);
  },
);

test('F9.1e in the preview, a step shown earlier is the picture of the scene that only holds those steps, with no shadow or occlusion left by the hidden voxels', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);

  // What the first two steps alone look like, each as a scene of its own.
  await openScene(page, { voxels: houseVoxels(1) }, 'Étape 1 / 1');
  await page.mouse.move(away.x, away.y);
  const onlyFirst = await showPreview(page, canvas);
  await openScene(page, { voxels: houseVoxels(2) }, 'Étape 2 / 2');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  await expectCanvas(canvas, onlyFirst, false);
  const onlyTwo = await settledScreenshot(canvas);

  // The whole scene, replayed back to each of those steps.
  await openScene(page, { voxels: houseVoxels() }, 'Étape 3 / 3');
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const whole = await settledScreenshot(canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-1e-replay-step3.png` });
  expect(comparePictures(onlyTwo, whole, SAME_PICTURE_TOLERANCE).changed).toBeGreaterThan(
    2000,
  );

  await page.getByRole('option', { name: /^Étape 2,/ }).click();
  await expectFooter(page, 'Étape 2 / 3');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, whole, false);
  const replayedTwo = await settledScreenshot(canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-1e-replay-step2.png` });
  expect(comparePictures(onlyTwo, replayedTwo, SAME_PICTURE_TOLERANCE)).toMatchObject({
    sameSize: true,
    changed: 0,
  });

  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await expectFooter(page, 'Étape 1 / 3');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, replayedTwo, false);
  const replayedOne = await settledScreenshot(canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-1e-replay-step1.png` });
  expect(comparePictures(onlyFirst, replayedOne, SAME_PICTURE_TOLERANCE)).toMatchObject({
    sameSize: true,
    changed: 0,
  });

  // Back on the last step: the whole picture again, and nothing was left behind.
  await page.getByRole('button', { name: 'Aller à la fin' }).click();
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  await expectCanvas(canvas, whole, true);
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------
// F9.2 — the PNG capture
// ---------------------------------------------------------------------------------------

test('F9.2 Capture PNG downloads a PNG of the viewport without the interface while the preview is shown', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  await recordNotices(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  const preview = await showPreview(page, canvas);
  const size = await bufferSize(canvas);

  const file = await capture(page);
  await keepPageWithMessages(page, `${EVIDENCE}/f9-2-after-capture.png`);
  expect(file.fileName).toBe('Maison.png');
  expect({ width: file.width, height: file.height }).toEqual(size);
  expect((await recordedNotice(page, '« Maison.png » capturé')).text).toBe(
    `« Maison.png » capturé · ${String(size.width)} × ${String(size.height)} px`,
  );

  // The picture of the viewport: the same as the canvas, with nothing of the interface
  // around it and no hover cursor, and it is a real, opaque, varied picture.
  const decoded = decodePng(file.bytes);
  expect({ width: decoded.width, height: decoded.height }).toEqual(size);
  let transparent = 0;
  for (let i = 3; i < decoded.pixels.length; i += 4) {
    if (decoded.pixels[i] !== 255) transparent += 1;
  }
  expect(transparent).toBe(0);
  expect(
    measureRegion(file.bytes, { left: 0, top: 0, right: size.width, bottom: size.height })
      .colors,
  ).toBeGreaterThan(500);
  const sameAsCanvas = comparePictures(preview, file.bytes, SCREENSHOT_TOLERANCE);
  expect(sameAsCanvas.sameSize).toBe(true);
  expect(sameAsCanvas.changed).toBeLessThan(SCREENSHOT_EDGE_NOISE);
  // The hint "Clic : ajouter un voxel…" over the bottom of the canvas is not in the file.
  await page.addStyleTag({
    content: '.viewport-hint { visibility: visible !important; }',
  });
  await expect(page.locator('.viewport-hint')).toBeVisible();
  const withHint = await settledScreenshot(canvas);
  expect(
    comparePictures(withHint, file.bytes, SCREENSHOT_TOLERANCE).changed,
  ).toBeGreaterThan(1000);

  // The view is as it was.
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

test('F9.2b a capture made from the editing view is the preview, without grid, axes or cursor, and leaves the editing view as it was', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const edit = await settledScreenshot(canvas);

  // With the hover cursor over the scene: it shows on screen, not in the file.
  await page.mouse.move(center.x, center.y);
  await expectCanvas(canvas, edit, false);
  const hovered = await capture(page);
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, edit, true);
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  const unhovered = await capture(page);
  expect(hovered.bytes.equals(unhovered.bytes)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/f9-2b-after-capture-from-edit.png` });

  // The same file as from the preview.
  const preview = await showPreview(page, canvas);
  const fromPreview = await capture(page);
  expect(fromPreview.bytes.equals(hovered.bytes)).toBe(true);
  expect(
    comparePictures(preview, hovered.bytes, SCREENSHOT_TOLERANCE).changed,
  ).toBeLessThan(SCREENSHOT_EDGE_NOISE);
  // And not the editing view: no grid, no axes (many pixels differ).
  expect(
    comparePictures(edit, hovered.bytes, SCREENSHOT_TOLERANCE).changed,
  ).toBeGreaterThan(5000);
  await expectCanvas(canvas, preview, true);
  expect(errors).toEqual([]);
});

test('F9.2c the ×2 size of the menu gives a PNG of twice the size of the viewport, the same picture sharper', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  await recordNotices(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const edit = await settledScreenshot(canvas);
  const size = await bufferSize(canvas);

  const double = await capture(page, 'double');
  await keepPageWithMessages(page, `${EVIDENCE}/f9-2c-after-capture-x2.png`);
  expect({ width: double.width, height: double.height }).toEqual({
    width: 2 * size.width,
    height: 2 * size.height,
  });
  expect(double.fileName).toBe('Maison.png');
  expect((await recordedNotice(page, '« Maison.png » capturé')).text).toBe(
    `« Maison.png » capturé · ${String(2 * size.width)} × ${String(2 * size.height)} px`,
  );
  const single = await capture(page);
  expect({ width: single.width, height: single.height }).toEqual(size);

  // Same picture: the mean brightness of the whole file and of a block of the scene agree.
  const whole = (png: Buffer, scale: number): number =>
    measureRegion(png, {
      left: 300 * scale,
      top: 200 * scale,
      right: 700 * scale,
      bottom: 500 * scale,
    }).mean;
  expect(Math.abs(whole(double.bytes, 2) - whole(single.bytes, 1))).toBeLessThan(2);
  // The view is as it was.
  await expect(previewSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, edit, true);
  expect(errors).toEqual([]);
});

test('F9.2d clicking Capture PNG twice in a row gives well-formed files and leaves the button usable', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  await recordNotices(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const edit = await settledScreenshot(canvas);

  const files: CapturedFile[] = [];
  const reading: Promise<void>[] = [];
  page.on('download', (download) => {
    reading.push(
      (async () => {
        files.push(
          readPngFile(
            download.suggestedFilename(),
            await readFile(await download.path()),
          ),
        );
      })(),
    );
  });
  const button = page.getByRole('button', { name: 'Capture PNG' });
  await button.dblclick();
  await recordedNotice(page, '« Maison.png » capturé');
  await expect.poll(() => files.length).toBeGreaterThan(0);
  await Promise.all(reading);
  // One file when the second click came while the capture ran, two when it came after.
  expect(files.length).toBeLessThanOrEqual(2);
  for (const file of files) {
    expect(file.bytes.equals(files[0]?.bytes ?? Buffer.alloc(0))).toBe(true);
    expect(file.fileName).toBe('Maison.png');
  }
  // The buttons are usable again once the capture is over.
  await expect(button).not.toHaveAttribute('aria-disabled', 'true');
  await expect(
    page.getByRole('button', { name: 'Taille de la capture' }),
  ).not.toHaveAttribute('aria-disabled', 'true');
  await expectCanvas(canvas, edit, true);

  // A third capture, afterwards, works as the first one did.
  const again = await capture(page);
  expect(again.bytes.equals(files[0]?.bytes ?? Buffer.alloc(0))).toBe(true);
  expect(errors).toEqual([]);
});

test('F9.2e a capture made during a replay shows the step displayed, with no shadow of the hidden voxels', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);

  // The reference: a scene that only holds the first two steps, captured as it is.
  await openScene(page, { name: 'Maison', voxels: houseVoxels(2) }, 'Étape 2 / 2');
  await page.mouse.move(away.x, away.y);
  const onlyTwo = await capture(page);
  await openScene(page, { name: 'Maison', voxels: houseVoxels(1) }, 'Étape 1 / 1');
  await page.mouse.move(away.x, away.y);
  const onlyOne = await capture(page);

  // The whole scene, replayed back to those steps, from the editing view and the preview.
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  const whole = await capture(page);
  await page.getByRole('option', { name: /^Étape 2,/ }).click();
  await expectFooter(page, 'Étape 2 / 3');
  await page.mouse.move(away.x, away.y);
  const replayedTwo = await capture(page);
  await page.getByRole('option', { name: /^Étape 1,/ }).click();
  await expectFooter(page, 'Étape 1 / 3');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const replayedOne = await capture(page);
  await showPreview(page, canvas);
  const replayedOneFromPreview = await capture(page);
  await page.screenshot({ path: `${EVIDENCE}/f9-2e-capture-during-replay.png` });

  expect(
    comparePictures(whole.bytes, replayedTwo.bytes, SAME_PICTURE_TOLERANCE).changed,
  ).toBeGreaterThan(2000);
  expect(
    comparePictures(onlyTwo.bytes, replayedTwo.bytes, SAME_PICTURE_TOLERANCE),
  ).toMatchObject({
    sameSize: true,
    changed: 0,
  });
  expect(
    comparePictures(onlyOne.bytes, replayedOne.bytes, SAME_PICTURE_TOLERANCE),
  ).toMatchObject({
    sameSize: true,
    changed: 0,
  });
  expect(replayedOneFromPreview.bytes.equals(replayedOne.bytes)).toBe(true);
  expect(errors).toEqual([]);
});

test('F9.2f a mirror plane shown over the view is not in the capture', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const plain = await settledScreenshot(canvas);
  const without = await capture(page);

  // Symmetry on the X and Z axes: both planes show on screen, in the editing view and in
  // the preview, and in no capture.
  await canvas.focus();
  await page.keyboard.press('s');
  await page.keyboard.press('Shift+s');
  await expect(page.getByRole('button', { name: /^Symétrie : / })).toBeVisible();
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, plain, false);
  const withPlanes = await capture(page);
  expect(withPlanes.bytes.equals(without.bytes)).toBe(true);
  const preview = await showPreview(page, canvas);
  await page.screenshot({ path: `${EVIDENCE}/f9-2f-mirror-plane-on-screen.png` });
  const fromPreview = await capture(page);
  expect(fromPreview.bytes.equals(without.bytes)).toBe(true);
  expect(
    comparePictures(preview, fromPreview.bytes, SCREENSHOT_TOLERANCE).changed,
  ).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('F9.2g after the window is resized, the preview and the capture follow its new size', async ({
  page,
  browser,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
  await page.mouse.move(away.x, away.y);
  await showPreview(page, canvas);

  const sizes = [
    { width: 1440, height: 900 },
    { width: 1024, height: 700 },
  ];
  for (const window of sizes) {
    await page.setViewportSize(window);
    await expect
      .poll(async () => (await bufferSize(canvas)).width)
      .toBe(window.width - 56 - 296);
    const size = await bufferSize(canvas);
    expect(size.height).toBeGreaterThan(400);
    await page.mouse.move(away.x, away.y);
    const single = await capture(page);
    expect({ width: single.width, height: single.height }).toEqual(size);
    const double = await capture(page, 'double');
    expect({ width: double.width, height: double.height }).toEqual({
      width: 2 * size.width,
      height: 2 * size.height,
    });
    await page.screenshot({
      path: `${EVIDENCE}/f9-2g-resized-${String(window.width)}.png`,
    });
  }

  // Back to the reference size: the preview is the picture a fresh page draws at that size.
  await page.setViewportSize(WINDOW);
  await expect.poll(async () => (await bufferSize(canvas)).width).toBe(928);
  await page.mouse.move(away.x, away.y);
  await canvas.focus();
  const resized = await settledScreenshot(canvas);
  const context = await browser.newContext({ viewport: WINDOW });
  try {
    const fresh = await context.newPage();
    answerConfirmations(fresh, 'accept');
    const freshCanvas = await openEditor(fresh);
    await openScene(fresh, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
    await fresh.mouse.move(away.x, away.y);
    const freshPreview = await showPreview(fresh, freshCanvas);
    expect(comparePictures(resized, freshPreview, SAME_PICTURE_TOLERANCE)).toMatchObject({
      sameSize: true,
      changed: 0,
    });
  } finally {
    await context.close();
  }
  expect(errors).toEqual([]);
});

test('F9.2h the file is named after the scene, with the characters a file name cannot hold replaced', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  answerConfirmations(page, 'accept');
  await openEditor(page);
  await openScene(
    page,
    { name: 'Ma maison: v2/final?', voxels: houseVoxels(1) },
    'Étape 1 / 1',
  );
  expect((await capture(page)).fileName).toBe('Ma maison- v2-final-.png');
  await openScene(page, { name: '...', voxels: houseVoxels(1) }, 'Étape 1 / 1');
  expect((await capture(page)).fileName).toBe('scene.png');
  await openScene(page, { name: 'été ☀ 日本', voxels: houseVoxels(1) }, 'Étape 1 / 1');
  expect((await capture(page)).fileName).toBe('été ☀ 日本.png');
  expect(errors).toEqual([]);
});

/**
 * KNOWN FAULT. The message of a capture names the file: with a scene name made of a very
 * long word, the name runs out of the message box, over its close button (the box has no
 * `overflow-wrap`). Cosmetic. Fix in `src/components/ui/toast.css` (`.toast__message`).
 */
test.fail(
  'F9.2i the message of a capture keeps a very long scene name inside its box',
  async ({ page }) => {
    test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
    answerConfirmations(page, 'accept');
    await openEditor(page);
    await recordNotices(page);
    await openScene(
      page,
      { name: 'a'.repeat(400), voxels: houseVoxels(1) },
      'Étape 1 / 1',
    );
    const file = await capture(page);
    expect(file.fileName.startsWith('aaaa')).toBe(true);
    await keepPageWithMessages(page, `${EVIDENCE}/f9-2i-long-name-message.png`);
    // The text may not end beyond the right edge of its box.
    expect((await recordedNotice(page, 'capturé')).overflow).toBeLessThanOrEqual(0);
  },
);

// ---------------------------------------------------------------------------------------
// F9.3 — the preview cannot start
// ---------------------------------------------------------------------------------------

/**
 * Makes the browser report no way to draw into high-precision images, the capability the
 * maquette preview probes. Serialized into the page before the application starts: it
 * cannot use anything defined outside its own body.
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
 * Makes every offscreen image of the preview report an incomplete framebuffer, as a
 * graphics card that does not support its format would. Serialized into the page.
 */
function makeFramebuffersIncomplete(): void {
  const original: unknown = Reflect.get(
    WebGL2RenderingContext.prototype,
    'checkFramebufferStatus',
  );
  if (typeof original !== 'function') return;
  /** `FRAMEBUFFER_INCOMPLETE_ATTACHMENT`. */
  const incomplete = 0x8cd6;
  Reflect.set(
    WebGL2RenderingContext.prototype,
    'checkFramebufferStatus',
    function (this: WebGL2RenderingContext, target: number): unknown {
      // The canvas itself is the default framebuffer: only the offscreen ones fail.
      if (this.getParameter(this.FRAMEBUFFER_BINDING) !== null) return incomplete;
      const status: unknown = Reflect.apply(original, this, [target]);
      return status;
    },
  );
}

/**
 * Makes the Nth indexed draw into an offscreen image throw, as a driver that fails in the
 * middle of the first image of the preview. The editing view draws into the canvas, never
 * into an offscreen image: it is not affected. Serialized into the page.
 *
 * @param nth - Which draw throws, counted from 1.
 */
function throwAtOffscreenDraw(nth: number): void {
  const original: unknown = Reflect.get(WebGL2RenderingContext.prototype, 'drawElements');
  if (typeof original !== 'function') return;
  let drawn = 0;
  Reflect.set(
    WebGL2RenderingContext.prototype,
    'drawElements',
    function (this: WebGL2RenderingContext, ...args: unknown[]): unknown {
      if (this.getParameter(this.FRAMEBUFFER_BINDING) !== null) {
        drawn += 1;
        if (drawn === nth) throw new Error('Simulated draw failure.');
      }
      const result: unknown = Reflect.apply(original, this, args);
      return result;
    },
  );
}

/**
 * Makes the shaders whose source holds a marker fail to link, as a graphics driver that
 * rejects them would. Serialized into the page.
 *
 * @param marker - Text found in the source of the shaders to refuse.
 */
function failShaders(marker: string): void {
  const prototype = WebGL2RenderingContext.prototype;
  const attach: unknown = Reflect.get(prototype, 'attachShader');
  const read: unknown = Reflect.get(prototype, 'getProgramParameter');
  if (typeof attach !== 'function' || typeof read !== 'function') return;
  const refused = new WeakSet();
  Reflect.set(
    prototype,
    'attachShader',
    function (this: WebGL2RenderingContext, program: WebGLProgram, shader: WebGLShader) {
      if (this.getShaderSource(shader)?.includes(marker) === true) refused.add(program);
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

/** A way for the preview to be unable to run, simulated in the page. */
interface PreviewFailure {
  /** What happens, to complete the title of the test. */
  readonly title: string;
  /** Installs the simulation in the page, before the application starts. */
  readonly install: (page: Page) => Promise<unknown>;
  /** What the interface says about it, in French. */
  readonly reason: string;
}

/** What the interface says when the graphics card lacks a capability. */
const CAPABILITY_REASON =
  'cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision';

/** What the interface says when the preview fails to start. */
const START_REASON =
  "l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur";

const PREVIEW_FAILURES: readonly PreviewFailure[] = [
  {
    title: 'the floating-point extension is missing',
    install: (page) => page.addInitScript(removeFloatColorBuffers),
    reason: CAPABILITY_REASON,
  },
  {
    title: 'a framebuffer is incomplete',
    install: (page) => page.addInitScript(makeFramebuffersIncomplete),
    reason: START_REASON,
  },
  {
    title: 'the very first offscreen draw throws',
    install: (page) => page.addInitScript(throwAtOffscreenDraw, 1),
    reason: START_REASON,
  },
  {
    title: 'a draw throws in the middle of the first image',
    install: (page) => page.addInitScript(throwAtOffscreenDraw, 3),
    reason: START_REASON,
  },
  {
    title: 'the shader of the final pass does not compile',
    install: (page) => page.addInitScript(failShaders, 'MaquetteComposite'),
    reason: START_REASON,
  },
  {
    title: 'the shader of the surface directions does not compile',
    install: (page) =>
      page.addInitScript(failShaders, 'uniform mat4 cameraProjectionMatrixInverse'),
    reason: START_REASON,
  },
  {
    title: 'the ambient occlusion shader does not compile',
    // Both shaders of the occlusion pass of Three.js read a noise texture.
    install: (page) => page.addInitScript(failShaders, 'uniform sampler2D tNoise'),
    reason: START_REASON,
  },
  {
    title: 'the bevel shader of the voxels does not compile',
    install: (page) => page.addInitScript(failShaders, 'bevel'),
    reason: START_REASON,
  },
];

for (const { title, install, reason } of PREVIEW_FAILURES) {
  test(`F9.3 when ${title}, a message says the preview is unavailable, the switch is disabled with its reason, the editing view is untouched and the capture still works`, async ({
    page,
  }) => {
    test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
    const errors = pageErrors(page);
    answerConfirmations(page, 'accept');
    await install(page);
    const canvas = await openEditor(page);
    const { center, away } = await viewportPoints(canvas);
    await openScene(page, { name: 'Maison', voxels: houseVoxels() }, 'Étape 3 / 3');
    await page.mouse.move(away.x, away.y);
    await canvas.focus();
    const edit = await settledScreenshot(canvas);
    const toggle = previewSwitch(page);
    // Nothing is probed, hence nothing announced, before the preview is asked for.
    await expect(toggle).not.toHaveAttribute('aria-disabled');
    expect(await notices(page)).not.toContainEqual(
      expect.stringContaining('indisponible'),
    );

    await clickPreviewSwitch(page, canvas);

    const announcement = `Aperçu maquette indisponible : ${reason}. Le mode édition reste utilisable.`;
    await expect(message(page, 'status', announcement)).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toHaveAccessibleDescription(
      `Aperçu maquette · Indisponible : ${reason}`,
    );
    await keepPageWithMessages(
      page,
      `${EVIDENCE}/f9-3-unavailable-${String(PREVIEW_FAILURES.findIndex((failure) => failure.title === title))}.png`,
    );
    // The editing view is exactly what it was, to the pixel.
    await expectCanvas(canvas, edit, true);

    // Asking again, by mouse or keyboard, changes nothing and does not announce again.
    await clickPreviewSwitch(page, canvas, true);
    await toggle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await canvas.focus();
    await expect(message(page, 'status', 'Aperçu maquette indisponible')).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expectCanvas(canvas, edit, true);

    // The capture falls back on the editing view, without grid, and says so.
    const size = await bufferSize(canvas);
    const captured = await capture(page);
    expect({ width: captured.width, height: captured.height }).toEqual(size);
    await expect(
      message(
        page,
        'status',
        `« Maison.png » capturé en rendu d'édition · ${String(size.width)} × ${String(size.height)} px. Aperçu maquette indisponible : ${reason}.`,
      ),
    ).toHaveCount(1);
    // No grid line in the file: a block of the table below the model is even, where the
    // editing view draws the lines of the grid.
    const lowerTable: PixelBox = { left: 420, top: 600, right: 455, bottom: 636 };
    expect(measureRegion(edit, lowerTable).spread).toBeGreaterThan(8);
    expect(measureRegion(captured.bytes, lowerTable).spread).toBeLessThan(4);
    await expectCanvas(canvas, edit, true);

    // Editing is untouched, a new scene included.
    await clickAndLeave(page, center, away);
    await expect(page.getByRole('contentinfo')).toContainText('Étape 3 / 3');
    await canvas.focus();
    await expectCanvas(canvas, edit, false);
    await page.keyboard.press('Control+z');
    await expectCanvas(canvas, edit, true);
    await openScene(page, { name: 'Autre', voxels: houseVoxels(2) }, 'Étape 2 / 2');
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(errors).toEqual([]);
  });
}

test('F9.3b without WebGL 2, a full-screen message replaces the editor and nothing throws', async ({
  page,
}) => {
  const errors = pageErrors(page);
  await page.addInitScript(() => {
    const original: unknown = Reflect.get(HTMLCanvasElement.prototype, 'getContext');
    if (typeof original !== 'function') return;
    Reflect.set(
      HTMLCanvasElement.prototype,
      'getContext',
      function (this: HTMLCanvasElement, type: string, ...rest: unknown[]): unknown {
        if (type === 'webgl2') return null;
        const context: unknown = Reflect.apply(original, this, [type, ...rest]);
        return context;
      },
    );
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(
    'Ce navigateur ne peut pas afficher la 3D (WebGL 2 désactivé ou absent). Essayez une version récente de Chrome, Firefox ou Edge.',
  );
  await page.screenshot({ path: `${EVIDENCE}/f9-3b-no-webgl2.png` });
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/**
 * KNOWN FAULT. The preview is checked on its first image only. A draw that fails later
 * (here: from the fifth offscreen draw on, the first frame shown after the check) is not
 * caught: the page throws on every frame, the switch stays on, no message appears and the
 * viewport is left in whatever state the failed frame left it in. The expected behavior,
 * asserted here, is the one of the failures of the first image: a message, the switch off
 * and disabled, the editing view back. Fix in `viewport-engine.ts` (`drawFrame`).
 */
test.fail(
  'F9.3c a draw that fails after the first image also sends the viewport back to the editing view with a message',
  async ({ page }) => {
    test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
    await page.addInitScript(() => {
      const original: unknown = Reflect.get(
        WebGL2RenderingContext.prototype,
        'drawElements',
      );
      if (typeof original !== 'function') return;
      let drawn = 0;
      Reflect.set(
        WebGL2RenderingContext.prototype,
        'drawElements',
        function (this: WebGL2RenderingContext, ...args: unknown[]): unknown {
          if (this.getParameter(this.FRAMEBUFFER_BINDING) !== null) {
            drawn += 1;
            if (drawn >= 5) throw new Error('Simulated draw failure.');
          }
          const result: unknown = Reflect.apply(original, this, args);
          return result;
        },
      );
    });
    answerConfirmations(page, 'accept');
    const canvas = await openEditor(page);
    await openScene(page, { voxels: houseVoxels() }, 'Étape 3 / 3');
    await clickPreviewSwitch(page, canvas);
    await expect(message(page, 'status', 'Aperçu maquette indisponible')).toHaveCount(1, {
      timeout: 5000,
    });
    await expect(previewSwitch(page)).toHaveAttribute('aria-disabled', 'true');
  },
);

/**
 * KNOWN FAULT. When the preview cannot start, the capture falls back on the editing view
 * "without grid" (design.md, "Capture PNG"), but the darker patch under the grid (the
 * footprint of the scene on the table) is still drawn: the table of the file is not even
 * as it is in a capture of the preview, which the design asks for in every capture. Fix in
 * `stage.ts` / `viewport-engine.ts` (`capturePng`): hide the footprint for a captured
 * image whatever the rendering.
 */
test.fail(
  'F9.3d the capture made in the editing view because the preview cannot start shows an even table, without the patch of the grid footprint',
  async ({ page }) => {
    test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
    answerConfirmations(page, 'accept');
    await page.addInitScript(removeFloatColorBuffers);
    const canvas = await openEditor(page);
    await openScene(page, { voxels: houseVoxels(1) }, 'Étape 1 / 1');
    await clickPreviewSwitch(page, canvas);
    const fallback = await capture(page);
    await keepPageWithMessages(page, `${EVIDENCE}/f9-3d-fallback-capture-page.png`);

    // Two blocks of the same row of the table, far below the model, side by side across the
    // border of the footprint of the 16-voxel grid. In the picture of the preview they
    // differ by the lighting alone, which hardly changes over twenty pixels.
    const outside = measureRegion(fallback.bytes, {
      left: 361,
      top: 612,
      right: 376,
      bottom: 628,
    });
    const inside = measureRegion(fallback.bytes, {
      left: 386,
      top: 612,
      right: 401,
      bottom: 628,
    });
    expect(Math.abs(inside.mean - outside.mean)).toBeLessThan(2);
  },
);

// ---------------------------------------------------------------------------------------
// Keyboard, layout
// ---------------------------------------------------------------------------------------

test('F9.4 the switch and the capture menu work from the keyboard: Tab order, Space, Enter, arrows and Escape', async ({
  page,
}) => {
  test.setTimeout(PREVIEW_TEST_TIMEOUT_MS);
  const errors = pageErrors(page);
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  const focused = (): Promise<string | null> =>
    page.evaluate(() => {
      const element = document.activeElement;
      return element === null
        ? null
        : (element.getAttribute('aria-label') ?? element.textContent.trim());
    });
  const toggle = previewSwitch(page);
  const menuButton = page.getByRole('button', { name: 'Taille de la capture' });
  const double = page.getByRole('menuitem', { name: '×2 · double taille' });
  const single = page.getByRole('menuitem', { name: '×1 · taille de la vue' });

  // Tab order of the right end of the bar: switch, capture, sizes, shortcuts.
  await toggle.focus();
  for (const expected of ['Capture PNG', 'Taille de la capture', 'Raccourcis']) {
    await page.keyboard.press('Tab');
    expect(await focused()).toContain(expected);
  }
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(toggle).toBeFocused();

  // Space, then Enter, flip the switch; the pictures change and come back.
  const edit = await settledScreenshot(canvas);
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, edit, false);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expectCanvas(canvas, edit, true);

  // The menu of sizes: Enter opens it on its first item, the arrows go round, Escape
  // closes it and gives the focus back.
  await menuButton.focus();
  await page.keyboard.press('Enter');
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await expect(single).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(double).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(single).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(double).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await expect(menuButton).toBeFocused();
  await expect(page.getByRole('menuitem')).toHaveCount(0);

  // Space opens it too; Enter on an item captures at that size, and the menu closes.
  await page.keyboard.press('Space');
  await expect(single).toBeFocused();
  const downloading = page.waitForEvent('download');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const file = readPngFile(
    ...(await (async (download) =>
      [download.suggestedFilename(), await readFile(await download.path())] as const)(
      await downloading,
    )),
  );
  const size = await bufferSize(canvas);
  expect({ width: file.width, height: file.height }).toEqual({
    width: 2 * size.width,
    height: 2 * size.height,
  });
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(menuButton).toBeFocused();

  // Enter on the capture button itself captures at the size of the viewport.
  await page.getByRole('button', { name: 'Capture PNG' }).focus();
  const keyboardCapture = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const second = await keyboardCapture;
  const bytes = readPngFile(
    second.suggestedFilename(),
    await readFile(await second.path()),
  );
  expect({ width: bytes.width, height: bytes.height }).toEqual(size);
  expect(errors).toEqual([]);
});

test('F9.5 the top bar never scrolls sideways at 1024, 1280, 1440 and 1600 px, and shows the labels the design gives each width', async ({
  page,
}) => {
  await openEditor(page);
  const switchLabel = previewSwitch(page).getByText('Aperçu maquette');
  const captureLabel = page
    .getByRole('button', { name: 'Capture PNG' })
    .getByText('Capture PNG');
  const widths = [
    { width: 1024, switchLabel: false, captureLabel: false },
    { width: 1280, switchLabel: false, captureLabel: false },
    { width: 1440, switchLabel: true, captureLabel: false },
    { width: 1600, switchLabel: true, captureLabel: true },
  ];
  for (const { width, switchLabel: showsSwitch, captureLabel: showsCapture } of widths) {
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
    // Every control of the right end stays inside the window.
    for (const control of [
      previewSwitch(page),
      page.getByRole('button', { name: 'Capture PNG' }),
      page.getByRole('button', { name: 'Taille de la capture' }),
      page.getByRole('button', { name: 'Raccourcis' }),
    ]) {
      const box = await control.boundingBox();
      expect(box, `${String(width)} px`).not.toBeNull();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(
        true,
      );
    }
    const switchWidth = await switchLabel.evaluate(
      (e) => e.getBoundingClientRect().width,
    );
    const captureWidth = await captureLabel.evaluate(
      (e) => e.getBoundingClientRect().width,
    );
    if (showsSwitch) expect(switchWidth, `${String(width)} px`).toBeGreaterThan(50);
    else expect(switchWidth, `${String(width)} px`).toBeLessThanOrEqual(1);
    if (showsCapture) expect(captureWidth, `${String(width)} px`).toBeGreaterThan(50);
    else expect(captureWidth, `${String(width)} px`).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: `${EVIDENCE}/f9-5-top-bar-${String(width)}.png`,
      clip: { x: 0, y: 0, width, height: 60 },
    });
  }
});

test('F9.5b where its label is hidden, the switch still has its name in its tooltip, and the sizes menu opens above the palette', async ({
  page,
}) => {
  await openEditor(page);
  const toggle = previewSwitch(page);
  await toggle.hover();
  await expect(page.getByRole('tooltip')).toContainText('Aperçu maquette');
  await page.mouse.move(20, 400);
  await page.getByRole('button', { name: 'Taille de la capture' }).click();
  const item = page.getByRole('menuitem', { name: '×2 · double taille' });
  await expect(item).toBeVisible();
  // The menu is on top: the element found at its center is the item itself.
  const onTop = await item.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit !== null && element.contains(hit);
  });
  expect(onTop).toBe(true);
  await page.screenshot({
    path: `${EVIDENCE}/f9-5b-size-menu.png`,
    clip: { x: 700, y: 0, width: 580, height: 160 },
  });
});
