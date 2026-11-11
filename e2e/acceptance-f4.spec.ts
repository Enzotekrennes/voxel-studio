/**
 * Acceptance tests of F4 (`.vox` import and export), written from the outside. The
 * `.vox` files are built byte by byte from the public MagicaVoxel format description
 * (header `VOX `, version 150, chunks MAIN / SIZE / XYZI / RGBA) and the files the
 * application exports are decoded with a reader of this file, never with the code of the
 * application. The scene the application holds is read through the `.voxstudio` file it
 * saves (see `acceptance-support.ts`). No file made by MagicaVoxel itself is used: every
 * file here is hand-made. Screenshots go to `tests/evidence/f4/`.
 */
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  expect,
  test,
  type FileChooser,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  answerConfirmations,
  expectFooter,
  message,
  openProjectBytes,
  projectFile,
  readAutosave,
  saveAndRead,
  sortedVoxels,
  type DecodedProject,
  type FileVoxel,
  type Rgba,
} from './acceptance-support';
import { clickAndLeave, expectCanvas, openEditor, viewportPoints } from './support';

/** Folder of the screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f4';

/** Number of usable colors of a `.vox` palette (index 0 means "empty"). */
const COLOR_COUNT = 255;

/** A voxel of a `.vox` model: x, y, z (z is up) and color index 1 to 255. */
type VoxVoxel = readonly [x: number, y: number, z: number, index: number];

/** A model of a `.vox` file, in `.vox` axes. */
interface VoxModel {
  readonly size: readonly [x: number, y: number, z: number];
  readonly voxels: readonly VoxVoxel[];
}

/** A chunk found in a `.vox` file by {@link parseVox}. */
interface VoxChunk {
  readonly id: string;
  readonly content: Buffer;
  readonly childrenBytes: number;
}

/** A `.vox` file decoded by {@link parseVox}. */
interface ParsedVox {
  readonly version: number;
  /** Children length that `MAIN` announces. */
  readonly mainChildrenBytes: number;
  /** Content length that `MAIN` announces. */
  readonly mainContentBytes: number;
  /** Chunks under `MAIN`, in file order. */
  readonly chunks: readonly VoxChunk[];
  /** Models, one per `SIZE` chunk followed by an `XYZI` chunk. */
  readonly models: readonly VoxModel[];
  /** The 256 entries of the `RGBA` chunk, or `null` when there is none. */
  readonly rgba: readonly Rgba[] | null;
}

/**
 * Encodes unsigned 32-bit integers, little-endian.
 *
 * @param values - Integers to encode.
 * @returns Four bytes per value.
 */
function u32(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    bytes.writeUInt32LE(value, index * 4);
  });
  return bytes;
}

/**
 * Builds a chunk: id, content length, children length, content, children.
 *
 * @param id - Four-character chunk id.
 * @param content - Content bytes.
 * @param children - Bytes of the children chunks.
 * @returns The bytes of the chunk.
 */
function chunk(
  id: string,
  content: Buffer = Buffer.alloc(0),
  children: Buffer = Buffer.alloc(0),
): Buffer {
  return Buffer.concat([
    Buffer.from(id, 'latin1'),
    u32(content.length, children.length),
    content,
    children,
  ]);
}

/**
 * Builds the `SIZE` and `XYZI` chunks of a model.
 *
 * @param model - The model.
 * @returns The two chunks, one after the other.
 */
function modelChunks(model: VoxModel): Buffer {
  return Buffer.concat([
    chunk('SIZE', u32(...model.size)),
    chunk(
      'XYZI',
      Buffer.concat([u32(model.voxels.length), Buffer.from(model.voxels.flat())]),
    ),
  ]);
}

/**
 * Colors of a hand-made `RGBA` chunk: a distinct color per index unless given, so that
 * an index read off by one gives another color.
 *
 * @param index - Color index, 1 to 255.
 * @param given - Colors set by the test, by index.
 * @returns The color of that index.
 */
function colorOf(index: number, given: Readonly<Record<number, Rgba>>): Rgba {
  return given[index] ?? [index, 255 - index, (index * 7) % 256, 255];
}

/**
 * Builds an `RGBA` chunk. As the format has it, the entry `i − 1` holds the color of
 * index `i`, and the 256th entry is unused.
 *
 * @param given - Colors set by the test, by index.
 * @returns The chunk.
 */
function rgbaChunk(given: Readonly<Record<number, Rgba>> = {}): Buffer {
  const entries = Buffer.alloc(256 * 4);
  for (let index = 1; index <= COLOR_COUNT; index += 1) {
    colorOf(index, given).forEach((channel, offset) => {
      entries.writeUInt8(channel, (index - 1) * 4 + offset);
    });
  }
  return chunk('RGBA', entries);
}

/**
 * Builds a whole `.vox` file.
 *
 * @param children - Chunks that follow `MAIN`'s own (empty) content, in order.
 * @param version - Format version in the header.
 * @returns The bytes of the file.
 */
function voxFile(children: readonly Buffer[], version = 150): Buffer {
  return Buffer.concat([
    Buffer.from('VOX ', 'latin1'),
    u32(version),
    chunk('MAIN', Buffer.alloc(0), Buffer.concat(children)),
  ]);
}

/**
 * Decodes a `.vox` file, independently of the application.
 *
 * @param bytes - Content of the file.
 * @returns The decoded file.
 * @throws Error when the structure is not that of a `.vox` file.
 */
function parseVox(bytes: Buffer): ParsedVox {
  if (bytes.subarray(0, 4).toString('latin1') !== 'VOX ') throw new Error('Bad magic');
  const version = bytes.readUInt32LE(4);
  if (bytes.subarray(8, 12).toString('latin1') !== 'MAIN') throw new Error('No MAIN');
  const mainContentBytes = bytes.readUInt32LE(12);
  const mainChildrenBytes = bytes.readUInt32LE(16);
  const chunks: VoxChunk[] = [];
  let offset = 20 + mainContentBytes;
  const end = 20 + mainContentBytes + mainChildrenBytes;
  while (offset < end) {
    const id = bytes.subarray(offset, offset + 4).toString('latin1');
    const contentBytes = bytes.readUInt32LE(offset + 4);
    const childrenBytes = bytes.readUInt32LE(offset + 8);
    chunks.push({
      id,
      content: bytes.subarray(offset + 12, offset + 12 + contentBytes),
      childrenBytes,
    });
    offset += 12 + contentBytes + childrenBytes;
  }
  if (offset !== end) throw new Error('Chunks do not end where MAIN ends');
  const models: VoxModel[] = [];
  let size: VoxModel['size'] | null = null;
  for (const { id, content } of chunks) {
    if (id === 'SIZE') {
      size = [content.readUInt32LE(0), content.readUInt32LE(4), content.readUInt32LE(8)];
    } else if (id === 'XYZI' && size !== null) {
      const count = content.readUInt32LE(0);
      const voxels: VoxVoxel[] = [];
      for (let index = 0; index < count; index += 1) {
        const at = 4 + index * 4;
        voxels.push([
          content[at] ?? 0,
          content[at + 1] ?? 0,
          content[at + 2] ?? 0,
          content[at + 3] ?? 0,
        ]);
      }
      models.push({ size, voxels });
    }
  }
  const palette = chunks.find((candidate) => candidate.id === 'RGBA');
  const rgba =
    palette === undefined
      ? null
      : Array.from({ length: 256 }, (_, index): Rgba => [
          palette.content[index * 4] ?? 0,
          palette.content[index * 4 + 1] ?? 0,
          palette.content[index * 4 + 2] ?? 0,
          palette.content[index * 4 + 3] ?? 0,
        ]);
  return { version, mainContentBytes, mainChildrenBytes, chunks, models, rgba };
}

/**
 * Converts the voxels of a `.vox` model to what the editor must hold. The `.vox` Z axis
 * points up and the editor's Y axis does: `(x, y, z)` becomes `(x, z, sizeY − 1 − y)`
 * (plan, decision D9).
 *
 * @param model - The model.
 * @returns The voxels in editor axes, all at step 1, sorted.
 */
function expectedSceneVoxels(model: VoxModel): FileVoxel[] {
  return sortedVoxels(
    model.voxels.map(([x, y, z, index]) => ({
      x,
      y: z,
      z: model.size[1] - 1 - y,
      color: index,
      step: 1,
    })),
  );
}

/**
 * Reads the palette of a saved project as `.vox`-style entries, color `i` at `i − 1`.
 *
 * @param project - Decoded `.voxstudio` file.
 * @returns The 255 usable colors.
 */
function projectColors(project: DecodedProject): Rgba[] {
  return Array.from({ length: COLOR_COUNT }, (_, index): Rgba => [
    project.palette[index * 4] ?? -1,
    project.palette[index * 4 + 1] ?? -1,
    project.palette[index * 4 + 2] ?? -1,
    project.palette[index * 4 + 3] ?? -1,
  ]);
}

/**
 * Chooses a file with the "Importer .vox" button of the top bar.
 *
 * @param page - Page of the test, with the editor open.
 * @param name - Name of the file given to the application.
 * @param content - Bytes of the file.
 */
async function importVox(page: Page, name: string, content: Buffer): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importer .vox' }).click();
  await (
    await choosing
  ).setFiles({ name, mimeType: 'application/octet-stream', buffer: content });
}

/**
 * Exports the scene to `.vox` through the Exporter menu.
 *
 * @param page - Page of the test, with the editor open.
 * @returns The suggested file name and the bytes written.
 */
async function exportVox(page: Page): Promise<{ fileName: string; bytes: Buffer }> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
  const download = await downloading;
  return {
    fileName: download.suggestedFilename(),
    bytes: await readFile(await download.path()),
  };
}

/**
 * Counts the pixels of the canvas whose dominant channel is a given one.
 *
 * @param page - Page that holds the canvas; used to decode the screenshot.
 * @param canvas - The canvas of the viewport.
 * @param channel - `r`, `g` or `b`.
 * @returns Pixels where that channel is above 120 and 50 above both others.
 */
async function countDominant(
  page: Page,
  canvas: Locator,
  channel: 'r' | 'g' | 'b',
): Promise<number> {
  const picture = await canvas.screenshot();
  return page.evaluate(
    async ({ base64, wanted }) => {
      // Decoded from the bytes rather than through an image address: the Content Security
      // Policy of the application allows no `data:` image.
      const png = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([png], { type: 'image/png' }));
      const surface = document.createElement('canvas');
      surface.width = image.width;
      surface.height = image.height;
      const context = surface.getContext('2d');
      if (context === null) throw new Error('No 2D context.');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const index = { r: 0, g: 1, b: 2 }[wanted];
      let count = 0;
      for (let at = 0; at < data.length; at += 4) {
        const value = data[at + index] ?? 0;
        const others = [0, 1, 2]
          .filter((other) => other !== index)
          .map((other) => data[at + other] ?? 0);
        if (value > 120 && others.every((other) => value > other + 50)) count += 1;
      }
      return count;
    },
    { base64: picture.toString('base64'), wanted: channel },
  );
}

/** The first valid file of the tests: a 5 × 4 × 3 model, three colors that tell apart. */
const NOMINAL_COLORS: Readonly<Record<number, Rgba>> = {
  1: [220, 30, 30, 255],
  2: [30, 200, 40, 255],
  3: [40, 60, 230, 255],
  9: [12, 34, 56, 255],
};

/** Voxels of the nominal file: corners, an edge and a lone voxel, none symmetric. */
const NOMINAL_VOXELS: readonly VoxVoxel[] = [
  [0, 0, 0, 1],
  [4, 0, 0, 2],
  [0, 3, 0, 3],
  [4, 3, 2, 1],
  [2, 1, 1, 2],
  [2, 2, 1, 3],
  [3, 0, 2, 9],
];

/** The nominal model. */
const NOMINAL_MODEL: VoxModel = { size: [5, 4, 3], voxels: NOMINAL_VOXELS };

/** The nominal file, with its own palette. */
function nominalFile(): Buffer {
  return voxFile([modelChunks(NOMINAL_MODEL), rgbaChunk(NOMINAL_COLORS)]);
}

test('F4.1 a .vox file is imported: voxels at their place, with their colors, all at step 1', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const empty = await canvas.screenshot();
  expect(await countDominant(page, canvas, 'g')).toBe(0);
  expect(await countDominant(page, canvas, 'b')).toBe(0);

  await importVox(page, 'Mon modèle.vox', nominalFile());

  await expectFooter(page, 'Étape 1 / 1 · 7 voxels');
  await expect(page.getByRole('banner')).toContainText('Mon modèle');
  await expect(
    message(page, 'status', '« Mon modèle.vox » importé · 7 voxels.'),
  ).toHaveCount(1);
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, empty, false);
  // The colors show on screen: the green and the blue voxels were nowhere before.
  await expect.poll(() => countDominant(page, canvas, 'g')).toBeGreaterThan(50);
  expect(await countDominant(page, canvas, 'b')).toBeGreaterThan(50);

  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 5, y: 3, z: 4 });
  expect(project.stepCount).toBe(1);
  expect(project.currentStep).toBe(1);
  expect(sortedVoxels(project.voxels)).toEqual(expectedSceneVoxels(NOMINAL_MODEL));
  // Every color of the file's palette, with the one-entry shift of the format.
  expect(projectColors(project)).toEqual(
    Array.from({ length: COLOR_COUNT }, (_, at) => colorOf(at + 1, NOMINAL_COLORS)),
  );
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(1);
  await page.mouse.move(away.x, away.y);
  await page.screenshot({ path: `${EVIDENCE}/import-nominal.png` });
});

test('F4.1b a .vox file without RGBA chunk uses the default palette of the format', async ({
  page,
}) => {
  await openEditor(page);
  const voxels: VoxVoxel[] = [
    [0, 0, 0, 1],
    [1, 0, 0, 2],
    [2, 0, 0, 7],
    [3, 0, 0, 37],
    [4, 0, 0, 216],
    [5, 0, 0, 226],
    [6, 0, 0, 236],
    [7, 0, 0, 246],
    [8, 0, 0, 255],
  ];
  await importVox(
    page,
    'defaut.vox',
    voxFile([modelChunks({ size: [9, 1, 1], voxels })]),
  );
  await expectFooter(page, '· 9 voxels');
  const colors = projectColors((await saveAndRead(page)).project);
  // Values of the default palette of the format description (red, green, blue, alpha).
  expect(colors[0]).toEqual([255, 255, 255, 255]);
  expect(colors[1]).toEqual([255, 255, 204, 255]);
  expect(colors[6]).toEqual([255, 204, 255, 255]);
  expect(colors[36]).toEqual([204, 255, 255, 255]);
  expect(colors[215]).toEqual([238, 0, 0, 255]);
  expect(colors[225]).toEqual([0, 238, 0, 255]);
  expect(colors[235]).toEqual([0, 0, 238, 255]);
  expect(colors[245]).toEqual([238, 238, 238, 255]);
  expect(colors[254]).toEqual([17, 17, 17, 255]);
  expect(colors.every((color) => color[3] === 255)).toBe(true);
});

test('F4.1c a file of several models imports the first one only and says so', async ({
  page,
}) => {
  await openEditor(page);
  const first: VoxModel = {
    size: [3, 2, 2],
    voxels: [
      [0, 0, 0, 5],
      [2, 1, 1, 6],
    ],
  };
  const second: VoxModel = {
    size: [4, 4, 4],
    voxels: [
      [3, 3, 3, 7],
      [1, 1, 1, 8],
      [0, 0, 0, 9],
    ],
  };
  const pack = chunk('PACK', u32(2));
  await importVox(
    page,
    'deux.vox',
    voxFile([pack, modelChunks(first), modelChunks(second), rgbaChunk()]),
  );

  await expectFooter(page, '· 2 voxels');
  const warning = message(
    page,
    'status',
    'Le fichier contient 2 modèles : seul le premier a été importé.',
  );
  await expect(warning).toHaveCount(1);
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 3, y: 2, z: 2 });
  expect(sortedVoxels(project.voxels)).toEqual(expectedSceneVoxels(first));
});

test('F4.1d chunks the editor does not use are skipped, in any place, in versions 150 and 200', async ({
  page,
}) => {
  await openEditor(page);
  const model: VoxModel = {
    size: [4, 4, 4],
    voxels: [
      [1, 2, 3, 4],
      [0, 0, 0, 5],
    ],
  };
  const nested = chunk(
    'ZZZZ',
    Buffer.from([1, 2, 3]),
    chunk('MATL', Buffer.alloc(40, 7)),
  );
  for (const version of [150, 200]) {
    const bytes = voxFile(
      [
        chunk('rCAM', Buffer.alloc(16, 1)),
        nested,
        modelChunks(model),
        chunk('NOTE', Buffer.from('hello')),
        rgbaChunk(),
        chunk('LAYR', Buffer.alloc(20, 3)),
        chunk('nTRN', Buffer.alloc(33, 2)),
      ],
      version,
    );
    await importVox(page, `v${String(version)}.vox`, bytes);
    await expect(
      message(page, 'status', `« v${String(version)}.vox » importé · 2 voxels.`),
    ).toHaveCount(1);
    const { project } = await saveAndRead(page);
    expect(sortedVoxels(project.voxels)).toEqual(expectedSceneVoxels(model));
    expect(projectColors(project)).toEqual(
      Array.from({ length: COLOR_COUNT }, (_, at) => colorOf(at + 1, {})),
    );
  }
});

test('F4.1e the size limit is 256 per axis: 256 is imported, 257 and 0 are refused', async ({
  page,
}) => {
  await openEditor(page);
  const big: VoxModel = {
    size: [256, 256, 256],
    voxels: [
      [0, 0, 0, 1],
      [255, 255, 255, 2],
      [255, 0, 0, 3],
      [0, 255, 0, 4],
      [0, 0, 255, 5],
    ],
  };
  await importVox(page, 'grand.vox', voxFile([modelChunks(big), rgbaChunk()]));
  await expectFooter(page, '· 5 voxels');
  const saved = (await saveAndRead(page)).project;
  expect(saved.size).toEqual({ x: 256, y: 256, z: 256 });
  expect(sortedVoxels(saved.voxels)).toEqual(expectedSceneVoxels(big));

  // Refused sizes leave the 256 scene as it is.
  for (const [name, size] of [
    ['x257.vox', [257, 4, 4]],
    ['y257.vox', [4, 257, 4]],
    ['z257.vox', [4, 4, 257]],
    ['x0.vox', [0, 4, 4]],
    ['enorme.vox', [4_000_000_000, 4, 4]],
  ] as const) {
    await importVox(page, name, voxFile([modelChunks({ size, voxels: [[0, 0, 0, 1]] })]));
    await expect(message(page, 'alert', `Import impossible : « ${name} »`)).toHaveCount(
      1,
    );
  }
  await expectFooter(page, '· 5 voxels');
  expect((await saveAndRead(page)).project.size).toEqual({ x: 256, y: 256, z: 256 });
});

test('F4.1f an uppercase extension and a name with special characters give the scene name', async ({
  page,
}) => {
  await openEditor(page);
  const name = 'Château "A" <b> & ö.VOX';
  await importVox(page, name, nominalFile());
  await expectFooter(page, '· 7 voxels');
  await expect(page.getByRole('banner')).toContainText('Château "A" <b> & ö');
  await expect(page.getByRole('banner')).not.toContainText('.VOX');
  const { project } = await saveAndRead(page);
  expect(project.name).toBe('Château "A" <b> & ö');
});

test('F4.1g the Import button works from the keyboard', async ({ page }) => {
  await openEditor(page);
  const button = page.getByRole('button', { name: 'Importer .vox' });
  let chooser: FileChooser | null = null;
  // The focus can be taken back by the page while it finishes loading: try again.
  await expect(async () => {
    await button.focus();
    await expect(button).toBeFocused();
    const choosing = page.waitForEvent('filechooser', { timeout: 2000 });
    await page.keyboard.press('Enter');
    chooser = await choosing;
  }).toPass();
  await (chooser as FileChooser | null)?.setFiles({
    name: 'clavier.vox',
    mimeType: 'application/octet-stream',
    buffer: nominalFile(),
  });
  await expectFooter(page, '· 7 voxels');
});

test('F4.1h an imported scene survives a reload right after the import', async ({
  page,
}) => {
  await openEditor(page);
  await importVox(page, 'rechargé.vox', nominalFile());
  await expectFooter(page, '· 7 voxels');
  // No wait: leaving the page must write the automatic save.
  await page.reload();
  await openEditor(page);
  await expectFooter(page, 'Étape 1 / 1 · 7 voxels');
  await expect(page.getByRole('banner')).toContainText('rechargé');
  const saved = await readAutosave(page);
  expect(sortedVoxels(saved?.project.voxels ?? [])).toEqual(
    expectedSceneVoxels(NOMINAL_MODEL),
  );
});

test('F4.1i an import replaces the history and unlocks editing after a replay of an earlier step', async ({
  page,
}) => {
  await openEditor(page);
  await openProjectBytes(
    page,
    projectFile({
      size: { x: 8, y: 8, z: 8 },
      voxels: [
        { x: 1, y: 0, z: 1, color: 1, step: 1 },
        { x: 2, y: 0, z: 1, color: 2, step: 2 },
        { x: 3, y: 0, z: 1, color: 3, step: 3 },
      ],
    }),
  );
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await page.getByRole('listbox', { name: 'Étapes' }).getByRole('option').first().click();
  await expect(page.getByRole('button', { name: 'Ajouter' })).toBeDisabled();

  await importVox(page, 'apres.vox', nominalFile());

  await expectFooter(page, 'Étape 1 / 1 · 7 voxels');
  await expect(page.getByRole('button', { name: 'Ajouter' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(
    page.getByRole('listbox', { name: 'Étapes' }).getByRole('option'),
  ).toHaveCount(1);
});

test('F4.1j a model with no voxel is read without error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openEditor(page);
  await importVox(
    page,
    'vide.vox',
    voxFile([modelChunks({ size: [3, 3, 3], voxels: [] })]),
  );
  // Either the empty model is opened, or it is refused with a message: never silence.
  await expect
    .poll(async () => {
      const opened = await message(page, 'status', '« vide.vox » importé').count();
      const refused = await message(page, 'alert', '« vide.vox »').count();
      return opened + refused;
    })
    .toBe(1);
  expect(errors).toEqual([]);
});

test('F4.1l a large full model (80³, 512 000 voxels) is imported and exported back whole', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openEditor(page);
  const side = 80;
  const voxels: VoxVoxel[] = [];
  for (let z = 0; z < side; z += 1) {
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        voxels.push([x, y, z, 1 + ((x + 2 * y + 3 * z) % COLOR_COUNT)]);
      }
    }
  }
  const model: VoxModel = { size: [side, side, side], voxels };
  await importVox(page, 'plein.vox', voxFile([modelChunks(model), rgbaChunk()]));
  await expect(
    message(page, 'status', '« plein.vox » importé · 512000 voxels.'),
  ).toHaveCount(1, { timeout: 60_000 });

  const { bytes } = await exportVox(page);
  const [back] = parseVox(bytes).models;
  expect(back?.size).toEqual([side, side, side]);
  expect(back?.voxels).toHaveLength(side ** 3);
  // Spot checks: a position of the source file holds the same color in the exported one.
  const colorsByPosition = new Map(
    (back?.voxels ?? []).map(([x, y, z, index]) => [
      `${String(x)},${String(y)},${String(z)}`,
      index,
    ]),
  );
  for (const [x, y, z] of [
    [0, 0, 0],
    [79, 79, 79],
    [12, 40, 7],
    [33, 5, 71],
  ] as const) {
    expect(colorsByPosition.get(`${String(x)},${String(y)},${String(z)}`)).toBe(
      1 + ((x + 2 * y + 3 * z) % COLOR_COUNT),
    );
  }
});

test('F4.1k a position written twice keeps one voxel; indexes reach 255', async ({
  page,
}) => {
  await openEditor(page);
  const voxels: VoxVoxel[] = [
    [1, 1, 1, 10],
    [1, 1, 1, 255],
    [0, 0, 0, 255],
  ];
  await importVox(
    page,
    'doublon.vox',
    voxFile([modelChunks({ size: [2, 2, 2], voxels })]),
  );
  await expectFooter(page, '· 2 voxels');
  const { project } = await saveAndRead(page);
  expect(sortedVoxels(project.voxels).map((voxel) => voxel.color)).toEqual([255, 255]);
});

test('F4.2 a scene exported to .vox is a valid file with the right axes and palette, and reimports identically', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const colors: Record<number, Rgba> = {
    1: [200, 10, 20, 255],
    2: [11, 222, 33, 255],
    17: [1, 2, 3, 255],
    255: [250, 251, 252, 255],
    100: [90, 80, 70, 128],
  };
  // A non-cubic scene (7 × 5 × 9) with an asymmetric shape over three steps.
  const voxels: FileVoxel[] = [
    { x: 0, y: 0, z: 0, color: 1, step: 1 },
    { x: 6, y: 0, z: 0, color: 2, step: 1 },
    { x: 0, y: 4, z: 8, color: 17, step: 2 },
    { x: 6, y: 4, z: 8, color: 255, step: 2 },
    { x: 3, y: 2, z: 5, color: 100, step: 3 },
    { x: 3, y: 3, z: 5, color: 1, step: 3 },
    { x: 5, y: 1, z: 7, color: 2, step: 3 },
  ];
  await openProjectBytes(
    page,
    projectFile({ name: 'Tour', size: { x: 7, y: 5, z: 9 }, voxels, colors }),
  );
  await expectFooter(page, 'Étape 3 / 3 · 7 voxels');
  const original = (await saveAndRead(page)).project;
  const { away } = await viewportPoints(canvas);
  await page.mouse.move(away.x, away.y);
  const picture = await canvas.screenshot();

  const { fileName, bytes } = await exportVox(page);

  expect(fileName).toBe('Tour.vox');
  // The warning about the steps is given with the export.
  await expect(
    message(page, 'status', 'Les étapes ne sont pas conservées dans un fichier .vox.'),
  ).toHaveCount(1);
  await expect(message(page, 'status', '« Tour.vox » exporté · 7 voxels.')).toHaveCount(
    1,
  );

  // Structure: header, MAIN without content, three chunks, lengths consistent.
  const parsed = parseVox(bytes);
  expect(parsed.version).toBe(150);
  expect(parsed.mainContentBytes).toBe(0);
  expect(parsed.mainChildrenBytes).toBe(bytes.length - 20);
  expect(parsed.chunks.map((entry) => entry.id)).toEqual(['SIZE', 'XYZI', 'RGBA']);
  expect(parsed.chunks.every((entry) => entry.childrenBytes === 0)).toBe(true);
  expect(parsed.models).toHaveLength(1);
  const [model] = parsed.models;
  // Axes: `.vox` size is (x, z, y) of the scene; z is up.
  expect(model?.size).toEqual([7, 9, 5]);
  const exported = sortedVoxels(
    (model?.voxels ?? []).map(([x, y, z, index]) => ({
      x,
      y: z,
      z: 9 - 1 - y,
      color: index,
      step: 1,
    })),
  );
  expect(exported).toEqual(sortedVoxels(voxels.map((voxel) => ({ ...voxel, step: 1 }))));
  // Direct check of two voxels, written out by hand: scene (0,4,8) -> vox (0,0,4);
  // scene (3,2,5) -> vox (3,3,2).
  expect(model?.voxels).toContainEqual([0, 0, 4, 17]);
  expect(model?.voxels).toContainEqual([3, 3, 2, 100]);
  // Palette: color i is entry i - 1, alpha included.
  const entries = parsed.rgba ?? [];
  expect(entries).toHaveLength(256);
  expect(entries.slice(0, COLOR_COUNT)).toEqual(projectColors(original));
  expect(entries[99]).toEqual([90, 80, 70, 128]);
  expect(entries[254]).toEqual([250, 251, 252, 255]);

  // Reimport the exported bytes: positions and colors identical, steps merged into one.
  const questions = answerConfirmations(page, 'accept');
  await importVox(page, 'Tour.vox', bytes);
  await expectFooter(page, 'Étape 1 / 1 · 7 voxels');
  expect(questions).toEqual([]);
  const again = (await saveAndRead(page)).project;
  expect(again.size).toEqual(original.size);
  expect(sortedVoxels(again.voxels)).toEqual(
    sortedVoxels(original.voxels.map((voxel) => ({ ...voxel, step: 1 }))),
  );
  expect(projectColors(again)).toEqual(projectColors(original));
  expect(again.stepCount).toBe(1);

  // The picture is the same when the only step border is gone: compare with the
  // original scene shown on its last step only if there was one step. Here there were
  // three, so just keep the two pictures as evidence.
  await page.mouse.move(away.x, away.y);
  await canvas.screenshot({ path: `${EVIDENCE}/reimported.png` });
  expect(picture.length).toBeGreaterThan(0);
});

test('F4.2b export does not mark the scene as saved, and a single step gets no warning', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');
  const banner = page.getByRole('banner');
  await expect(banner).toContainText('Modifications non enregistrées');

  const { fileName, bytes } = await exportVox(page);

  expect(fileName).toBe('Scène sans titre.vox');
  await expect(
    message(page, 'status', '« Scène sans titre.vox » exporté · 1 voxel.'),
  ).toHaveCount(1);
  await expect(message(page, 'status', 'étapes ne sont pas conservées')).toHaveCount(0);
  await expect(banner).toContainText('Modifications non enregistrées');
  const parsed = parseVox(bytes);
  expect(parsed.models[0]?.size).toEqual([32, 32, 32]);
  expect(parsed.models[0]?.voxels).toHaveLength(1);
});

test('F4.2f the file name comes from the scene name, without characters a file system refuses', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await dialog.getByLabel('Nom').fill('Château / tour: "A"? <b>');
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');

  const { fileName, bytes } = await exportVox(page);

  expect(fileName.endsWith('.vox')).toBe(true);
  expect(fileName).not.toMatch(/[/\\:*?"<>|]/);
  expect(fileName).toContain('Château');
  expect(parseVox(bytes).models[0]?.voxels).toHaveLength(1);
});

test('F4.2g exporting while an earlier step is shown still writes every voxel of the scene', async ({
  page,
}) => {
  await openEditor(page);
  await openProjectBytes(
    page,
    projectFile({
      size: { x: 8, y: 8, z: 8 },
      voxels: [
        { x: 1, y: 0, z: 1, color: 1, step: 1 },
        { x: 2, y: 0, z: 1, color: 2, step: 2 },
        { x: 3, y: 0, z: 1, color: 3, step: 3 },
      ],
    }),
  );
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  await page.getByRole('listbox', { name: 'Étapes' }).getByRole('option').first().click();
  await expect(page.getByRole('button', { name: 'Ajouter' })).toBeDisabled();

  const { bytes } = await exportVox(page);

  const [model] = parseVox(bytes).models;
  expect(model?.size).toEqual([8, 8, 8]);
  expect([...(model?.voxels ?? [])].sort()).toEqual([
    [1, 6, 0, 1],
    [2, 6, 0, 2],
    [3, 6, 0, 3],
  ]);
  await expect(
    message(page, 'status', 'Les étapes ne sont pas conservées dans un fichier .vox.'),
  ).toHaveCount(1);
});

test('F4.2c an empty scene produces no .vox file and says so', async ({ page }) => {
  await openEditor(page);
  let downloads = 0;
  page.on('download', () => {
    downloads += 1;
  });
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.vox', exact: true }).click();
  await expect(
    message(page, 'status', 'La scène est vide : rien à exporter.'),
  ).toHaveCount(1);
  await page.waitForTimeout(300);
  expect(downloads).toBe(0);
});

test('F4.2d a 256 × 256 × 256 scene exports with coordinates up to 255 and reimports', async ({
  page,
}) => {
  await openEditor(page);
  const voxels: FileVoxel[] = [
    { x: 0, y: 0, z: 0, color: 1, step: 1 },
    { x: 255, y: 255, z: 255, color: 255, step: 1 },
    { x: 255, y: 0, z: 0, color: 2, step: 1 },
    { x: 0, y: 255, z: 0, color: 3, step: 1 },
    { x: 0, y: 0, z: 255, color: 4, step: 1 },
  ];
  await openProjectBytes(page, projectFile({ size: { x: 256, y: 256, z: 256 }, voxels }));
  await expectFooter(page, '· 5 voxels');
  const { bytes } = await exportVox(page);
  const [model] = parseVox(bytes).models;
  expect(model?.size).toEqual([256, 256, 256]);
  // Scene (x, y, z) is `.vox` (x, 255 - z, y): written out by hand for each corner.
  expect(model?.voxels).toContainEqual([0, 255, 0, 1]);
  expect(model?.voxels).toContainEqual([255, 0, 255, 255]);
  expect(model?.voxels).toContainEqual([255, 255, 0, 2]);
  expect(model?.voxels).toContainEqual([0, 255, 255, 3]);
  expect(model?.voxels).toContainEqual([0, 0, 0, 4]);

  await importVox(page, 'plein.vox', bytes);
  await expect(message(page, 'status', '« plein.vox » importé · 5 voxels.')).toHaveCount(
    1,
  );
  const { project } = await saveAndRead(page);
  expect(project.size).toEqual({ x: 256, y: 256, z: 256 });
  expect(sortedVoxels(project.voxels)).toEqual(sortedVoxels(voxels));
});

test('F4.2e a file imported then exported keeps its voxel set, its colors and its alpha', async ({
  page,
}) => {
  await openEditor(page);
  const colors = {
    ...NOMINAL_COLORS,
    4: [5, 6, 7, 0] as const,
    5: [8, 9, 10, 77] as const,
  };
  const source: VoxModel = {
    size: [6, 4, 5],
    voxels: [...NOMINAL_VOXELS, [5, 2, 4, 4], [1, 1, 3, 5]],
  };
  await importVox(page, 'source.vox', voxFile([modelChunks(source), rgbaChunk(colors)]));
  await expectFooter(page, '· 9 voxels');
  const { bytes } = await exportVox(page);
  const parsed = parseVox(bytes);
  expect(parsed.models[0]?.size).toEqual([6, 4, 5]);
  expect([...(parsed.models[0]?.voxels ?? [])].sort().join('|')).toBe(
    [...source.voxels].sort().join('|'),
  );
  expect(parsed.rgba?.slice(0, COLOR_COUNT)).toEqual(
    Array.from({ length: COLOR_COUNT }, (_, at) => colorOf(at + 1, colors)),
  );
});

/** Files that must all be refused, with the part of the message that tells why. */
function refusedFiles(): [name: string, content: Buffer][] {
  const good = nominalFile();
  const model = modelChunks({ size: [3, 3, 3], voxels: [[0, 0, 0, 1]] });
  const sizeOnly = chunk('SIZE', u32(3, 3, 3));
  const xyziOf = (...records: number[][]): Buffer =>
    chunk('XYZI', Buffer.concat([u32(records.length), Buffer.from(records.flat())]));
  return [
    ['vide.vox', Buffer.alloc(0)],
    ['un-octet.vox', Buffer.from('V')],
    ['trois-octets.vox', Buffer.from('VOX')],
    ['entete-seul.vox', good.subarray(0, 8)],
    ['entete-et-demi-main.vox', good.subarray(0, 14)],
    ['sans-espace.vox', Buffer.concat([Buffer.from('VOXX', 'latin1'), good.subarray(4)])],
    ['minuscules.vox', Buffer.concat([Buffer.from('vox ', 'latin1'), good.subarray(4)])],
    ['json.vox', Buffer.from('{"version":1,"size":{"x":32}}')],
    ['texte.vox', Buffer.from('bonjour, ceci est un fichier texte '.repeat(10))],
    [
      'png.vox',
      Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'),
    ],
    ['zip.vox', Buffer.from('504b0304140000000800', 'hex')],
    [
      'voxstudio.vox',
      Buffer.from(JSON.stringify({ version: 1, size: { x: 4, y: 4, z: 4 } })),
    ],
    ['sans-main.vox', Buffer.concat([Buffer.from('VOX ', 'latin1'), u32(150), model])],
    [
      'main-announce-trop.vox',
      Buffer.concat([good.subarray(0, 16), u32(good.length), good.subarray(20)]),
    ],
    [
      'main-announce-enorme.vox',
      Buffer.concat([good.subarray(0, 16), u32(0xffffffff), good.subarray(20)]),
    ],
    ['sans-modele.vox', voxFile([rgbaChunk()])],
    ['size-sans-xyzi.vox', voxFile([sizeOnly, rgbaChunk()])],
    ['xyzi-avant-size.vox', voxFile([xyziOf([0, 0, 0, 1]), sizeOnly])],
    ['xyzi-sans-size.vox', voxFile([xyziOf([0, 0, 0, 1])])],
    ['size-court.vox', voxFile([chunk('SIZE', u32(3, 3)), xyziOf([0, 0, 0, 1])])],
    ['size-long.vox', voxFile([chunk('SIZE', u32(3, 3, 3, 3)), xyziOf([0, 0, 0, 1])])],
    ['xyzi-sans-compte.vox', voxFile([sizeOnly, chunk('XYZI', Buffer.from([1, 2]))])],
    [
      'compte-trop-grand.vox',
      voxFile([
        sizeOnly,
        chunk('XYZI', Buffer.concat([u32(5), Buffer.from([0, 0, 0, 1])])),
      ]),
    ],
    [
      'compte-trop-petit.vox',
      voxFile([
        sizeOnly,
        chunk('XYZI', Buffer.concat([u32(0), Buffer.from([0, 0, 0, 1])])),
      ]),
    ],
    [
      'compte-enorme.vox',
      voxFile([
        sizeOnly,
        chunk('XYZI', Buffer.concat([u32(0xffffffff), Buffer.from([0, 0, 0, 1])])),
      ]),
    ],
    ['voxel-hors-x.vox', voxFile([sizeOnly, xyziOf([3, 0, 0, 1])])],
    ['voxel-hors-y.vox', voxFile([sizeOnly, xyziOf([0, 3, 0, 1])])],
    ['voxel-hors-z.vox', voxFile([sizeOnly, xyziOf([0, 0, 3, 1])])],
    ['voxel-255.vox', voxFile([sizeOnly, xyziOf([0, 0, 255, 1])])],
    ['couleur-zero.vox', voxFile([sizeOnly, xyziOf([0, 0, 0, 1], [1, 1, 1, 0])])],
    [
      'rgba-court.vox',
      voxFile([
        modelChunks({ size: [3, 3, 3], voxels: [[0, 0, 0, 1]] }),
        chunk('RGBA', Buffer.alloc(1020)),
      ]),
    ],
    [
      'rgba-long.vox',
      voxFile([
        modelChunks({ size: [3, 3, 3], voxels: [[0, 0, 0, 1]] }),
        chunk('RGBA', Buffer.alloc(1028)),
      ]),
    ],
    [
      'chunk-inconnu-trop-long.vox',
      voxFile([model, chunk('ZZZZ', Buffer.alloc(4)).subarray(0, 14)]),
    ],
    [
      'chunk-longueur-enorme.vox',
      voxFile([
        model,
        Buffer.concat([Buffer.from('ZZZZ', 'latin1'), u32(0xfffffff0, 0)]),
      ]),
    ],
  ];
}

test('F4.3 invalid .vox files are refused with a message and the scene stays intact', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  await openProjectBytes(
    page,
    projectFile({
      name: 'Scène en cours',
      size: { x: 12, y: 10, z: 8 },
      voxels: [
        { x: 2, y: 0, z: 2, color: 4, step: 1 },
        { x: 3, y: 0, z: 2, color: 5, step: 2 },
        { x: 3, y: 1, z: 2, color: 6, step: 2 },
      ],
    }),
  );
  await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
  await page.mouse.move(away.x, away.y);
  const picture = await canvas.screenshot();
  const reference = (await saveAndRead(page)).project;
  const questions = answerConfirmations(page, 'accept');

  const failures: string[] = [];
  for (const [name, content] of refusedFiles()) {
    await importVox(page, name, content);
    const refusal = message(page, 'alert', `« ${name} »`);
    try {
      await expect(refusal).toHaveCount(1);
      await expect(refusal).toContainText('Import impossible');
      await expect(refusal).toContainText("La scène en cours n'a pas été modifiée.");
    } catch {
      failures.push(`${name}: no error message`);
    }
    const now = (await saveAndRead(page)).project;
    if (
      JSON.stringify({ ...now, voxels: sortedVoxels(now.voxels) }) !==
      JSON.stringify({ ...reference, voxels: sortedVoxels(reference.voxels) })
    ) {
      failures.push(`${name}: the current scene changed`);
    }
  }
  expect(failures).toEqual([]);
  expect(questions).toEqual([]);
  await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, picture, true);
  await page.screenshot({ path: `${EVIDENCE}/after-refusals.png` });
});

test('F4.3b every truncation of a valid file is refused', async ({ page }) => {
  test.setTimeout(180_000);
  await openEditor(page);
  await openProjectBytes(
    page,
    projectFile({ voxels: [{ x: 1, y: 0, z: 1, color: 2, step: 1 }] }),
  );
  await expectFooter(page, '· 1 voxel');
  const reference = (await saveAndRead(page)).project;
  const good = nominalFile();
  const cuts = new Set<number>();
  for (let cut = 0; cut <= 64; cut += 1) cuts.add(cut);
  for (const cut of [
    100,
    150,
    200,
    300,
    500,
    1000,
    good.length - 1030,
    good.length - 1024,
    good.length - 1023,
    good.length - 500,
    good.length - 2,
    good.length - 1,
  ])
    cuts.add(cut);

  const failures: string[] = [];
  for (const cut of [...cuts].filter((value) => value >= 0 && value < good.length)) {
    const name = `coupe-${String(cut)}.vox`;
    await importVox(page, name, good.subarray(0, cut));
    try {
      await expect(message(page, 'alert', `« ${name} »`)).toHaveCount(1);
    } catch {
      failures.push(`${name}: not refused`);
    }
    await expectFooter(page, '· 1 voxel');
  }
  expect(failures).toEqual([]);
  expect((await saveAndRead(page)).project).toEqual(reference);
  // The intact file imports.
  await importVox(page, 'entier.vox', good);
  await expectFooter(page, '· 7 voxels');
});

test('F4.3e a file over the size limit is refused without being read', async ({
  page,
}) => {
  await openEditor(page);
  await openProjectBytes(
    page,
    projectFile({ voxels: [{ x: 1, y: 0, z: 1, color: 2, step: 1 }] }),
  );
  await expectFooter(page, '· 1 voxel');
  // One byte over 128 MiB, the size limit of a file; the file is only extended with zeros,
  // which the browser never reads here.
  const limit = 128 * 1024 * 1024;
  const folder = await mkdtemp(join(tmpdir(), 'vox-limit-'));
  try {
    const path = join(folder, 'enorme.vox');
    const handle = await open(path, 'w');
    await handle.truncate(limit + 1);
    await handle.close();
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Importer .vox' }).click();
    await (await choosing).setFiles(path);
    const refusal = message(page, 'alert', '« enorme.vox »');
    await expect(refusal).toHaveCount(1);
    await expect(refusal).toContainText('fichier trop volumineux, 128 Mo au maximum');
    await expect(refusal).toContainText("La scène en cours n'a pas été modifiée.");
    await expectFooter(page, '· 1 voxel');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('F4.3c the refusal names the file and the reason in plain French', async ({
  page,
}) => {
  // Plain page load: the messages stay visible, unlike with the shared `openEditor`.
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await importVox(page, 'maison.vox', Buffer.from('{"version":1}'));
  const alert = page.getByRole('alert').filter({ hasText: 'Import impossible' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('« maison.vox »');
  await expect(alert).toContainText("n'est pas celui d'un fichier MagicaVoxel");
  await expect(alert).toContainText("La scène en cours n'a pas été modifiée.");
  await page.screenshot({ path: `${EVIDENCE}/refusal-message.png` });

  await importVox(page, 'coupe.vox', nominalFile().subarray(0, 60));
  await expect(
    page.getByRole('alert').filter({ hasText: '« coupe.vox »' }),
  ).toContainText('fichier incomplet');
});

test('F4.3d a refused file leaves undo, redo, the unsaved flag and the autosave as they were', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 1 voxel');
  const banner = page.getByRole('banner');
  await expect(banner).toContainText('Modifications non enregistrées');

  const questions = answerConfirmations(page, 'accept');
  await importVox(page, 'casse.vox', nominalFile().subarray(0, 30));
  await expect(message(page, 'alert', '« casse.vox »')).toHaveCount(1);

  expect(questions).toEqual([]);
  await expect(banner).toContainText('Modifications non enregistrées');
  await expectFooter(page, '· 1 voxel');
  // Redo is still there for the undone voxel, undo for the kept one.
  await expect(page.getByRole('button', { name: 'Rétablir' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Control+y');
  await expectFooter(page, '· 2 voxels');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 0 voxel');
});
/** Question asked before an import replaces a scene that is not saved in a file. */
const REPLACE_QUESTION =
  "La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « Petit.vox » ?";

/**
 * Lays two voxels in the middle of the view of an empty scene.
 *
 * @param page - Page of the test, with the editor open on an empty scene.
 * @param canvas - The canvas of the viewport.
 * @returns A screenshot of the canvas showing the two voxels, pointer away.
 */
async function layTwoVoxels(page: Page, canvas: Locator): Promise<Buffer> {
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 2 voxels');
  await page.mouse.move(away.x, away.y);
  return canvas.screenshot();
}

test('F4.4 declining the question keeps the scene that is not saved, undo and redo included', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { away } = await viewportPoints(canvas);
  const kept = await layTwoVoxels(page, canvas);
  const banner = page.getByRole('banner');
  const questions = answerConfirmations(page, 'dismiss');

  await importVox(page, 'Petit.vox', nominalFile());

  await expect.poll(() => questions).toEqual([REPLACE_QUESTION]);
  await expectFooter(page, '· 2 voxels');
  await expect(banner).toContainText('Scène sans titre');
  await page.mouse.move(away.x, away.y);
  await expectCanvas(canvas, kept, true);
  await expect(message(page, 'status', 'importé')).toHaveCount(0);
  await expect(message(page, 'alert', '')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 1 voxel');
  await page.keyboard.press('Control+y');
  await expectFooter(page, '· 2 voxels');
});

test('F4.4b accepting the question replaces the scene and empties the history', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  await layTwoVoxels(page, canvas);
  const questions = answerConfirmations(page, 'accept');

  await importVox(page, 'Petit.vox', nominalFile());

  await expectFooter(page, 'Étape 1 / 1 · 7 voxels');
  expect(questions).toEqual([REPLACE_QUESTION]);
  const banner = page.getByRole('banner');
  await expect(banner).toContainText('Petit');
  await expect(banner).toContainText('Modifications non enregistrées');
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Rétablir' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Control+z');
  await expectFooter(page, '· 7 voxels');
});

test('F4.4c no question is asked while nothing is lost; a change after a save asks again', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  const questions = answerConfirmations(page, 'dismiss');
  const banner = page.getByRole('banner');

  // Fresh scene: nothing to lose.
  await importVox(page, 'un.vox', nominalFile());
  await expectFooter(page, '· 7 voxels');
  expect(questions).toEqual([]);
  // The import leaves the scene not saved in a file: a second import asks.
  await importVox(page, 'deux.vox', nominalFile());
  await expect.poll(() => questions.length).toBe(1);
  await expect(banner).toContainText('un');

  // Once saved in a file, importing asks nothing.
  await saveAndRead(page);
  await expect(banner).toContainText('Enregistré');
  await importVox(page, 'trois.vox', nominalFile());
  await expect(banner).toContainText('trois');
  expect(questions).toHaveLength(1);

  // A new scene, saved, then changed: the import asks again.
  await page.keyboard.press('Control+Alt+n');
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await dialog.getByRole('button', { name: 'Créer la scène' }).click();
  await expect(dialog).toBeHidden();
  await clickAndLeave(page, center, away);
  await saveAndRead(page);
  await expect(banner).toContainText('Enregistré');
  await clickAndLeave(page, center, away);
  await expect(banner).toContainText('Modifications non enregistrées');
  await importVox(page, 'quatre.vox', nominalFile());
  await expect.poll(() => questions.length).toBe(2);
  expect(questions[1]).toContain('« quatre.vox »');
});
