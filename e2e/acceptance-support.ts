/**
 * Helpers shared by the acceptance tests of F1, F2, F3 and F5: building `.voxstudio`
 * files by hand, opening and saving files through the interface, answering the
 * confirmation asked before a file replaces an unsaved scene, reading what a saved file
 * holds, and decoding a downloaded binary glTF file independently of the application
 * code. Not a test file.
 */
import { readFile } from 'node:fs/promises';

import { expect, type Page } from '@playwright/test';

/** Number of usable palette colors in a project file. */
const PALETTE_COLORS = 255;

/** A color of the palette, channels from 0 to 255. */
export type Rgba = readonly [number, number, number, number];

/** A voxel written in a hand-made project file. */
export interface FileVoxel {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: number;
  readonly step: number;
}

/** Options of {@link projectFile}. */
export interface ProjectFileOptions {
  readonly name?: string;
  readonly size?: { readonly x: number; readonly y: number; readonly z: number };
  /** Colors by palette index (1-based); the other indexes are mid gray. */
  readonly colors?: Readonly<Record<number, Rgba>>;
  readonly currentStep?: number;
  readonly stepCount?: number;
  readonly voxels?: readonly FileVoxel[];
}

/** What a project file holds once decoded. */
export interface DecodedProject {
  readonly version: number;
  readonly name?: string;
  readonly size: { x: number; y: number; z: number };
  readonly palette: number[];
  readonly currentStep: number;
  readonly stepCount: number;
  readonly voxels: FileVoxel[];
}

/**
 * Encodes voxel records as the file format does: 6 bytes each, then base64.
 *
 * @param voxels - Voxels to encode.
 * @returns The base64 text.
 */
function encodeVoxels(voxels: readonly FileVoxel[]): string {
  const bytes = Buffer.alloc(voxels.length * 6);
  voxels.forEach((voxel, index) => {
    bytes.writeUInt8(voxel.x, index * 6);
    bytes.writeUInt8(voxel.y, index * 6 + 1);
    bytes.writeUInt8(voxel.z, index * 6 + 2);
    bytes.writeUInt8(voxel.color, index * 6 + 3);
    bytes.writeUInt16LE(voxel.step, index * 6 + 4);
  });
  return bytes.toString('base64');
}

/**
 * Builds the JSON object of a hand-made `.voxstudio` file.
 *
 * @param options - Content of the file.
 * @returns The object, ready to be altered to make an invalid file, then stringified.
 */
export function projectDocument(
  options: ProjectFileOptions = {},
): Record<string, unknown> {
  const palette: number[] = [];
  for (let index = 1; index <= PALETTE_COLORS; index += 1) {
    palette.push(...(options.colors?.[index] ?? [128, 128, 128, 255]));
  }
  const voxels = options.voxels ?? [];
  const stepCount =
    options.stepCount ?? Math.max(1, ...voxels.map((voxel) => voxel.step));
  return {
    version: 1,
    name: options.name ?? 'Fichier de test',
    size: options.size ?? { x: 16, y: 16, z: 16 },
    palette,
    currentStep: options.currentStep ?? stepCount,
    stepCount,
    voxels: encodeVoxels(voxels),
  };
}

/**
 * Builds the bytes of a hand-made `.voxstudio` file.
 *
 * @param options - Content of the file.
 * @returns The JSON text as a buffer.
 */
export function projectFile(options: ProjectFileOptions = {}): Buffer {
  return Buffer.from(JSON.stringify(projectDocument(options)));
}

/**
 * Decodes the text of a `.voxstudio` file, without the application code.
 *
 * @param text - JSON text of the file.
 * @returns The document, voxels decoded.
 */
export function decodeProject(text: string): DecodedProject {
  const document = JSON.parse(text) as Omit<DecodedProject, 'voxels'> & {
    voxels: string;
  };
  const bytes = Buffer.from(document.voxels, 'base64');
  const voxels: FileVoxel[] = [];
  for (let offset = 0; offset < bytes.length; offset += 6) {
    voxels.push({
      x: bytes.readUInt8(offset),
      y: bytes.readUInt8(offset + 1),
      z: bytes.readUInt8(offset + 2),
      color: bytes.readUInt8(offset + 3),
      step: bytes.readUInt16LE(offset + 4),
    });
  }
  return { ...document, voxels };
}

/**
 * Sorts voxels in a stable order so that two scenes can be compared.
 *
 * @param voxels - Voxels to sort.
 * @returns A sorted copy.
 */
export function sortedVoxels(voxels: readonly FileVoxel[]): FileVoxel[] {
  return [...voxels].sort(
    (a, b) => a.x - b.x || a.y - b.y || a.z - b.z || a.color - b.color || a.step - b.step,
  );
}

/**
 * Opens a file through the "Ouvrir" button.
 *
 * @param page - Page of the test.
 * @param file - Name and content of the file, or the path of a file on disk.
 * @remarks Returns once the file is chosen, before the application has read it. When the
 *   scene has changes not saved in a file, the application asks for a confirmation before
 *   a valid file replaces it: call {@link answerConfirmations} beforehand to give the
 *   answer, otherwise the box is dismissed and the scene stays.
 */
export async function openFile(
  page: Page,
  file: string | { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  await (await choosing).setFiles(file);
}

/**
 * Opens a hand-made project through the "Ouvrir" button.
 *
 * @param page - Page of the test.
 * @param content - Bytes of the file.
 * @param name - File name; `fichier.voxstudio` by default.
 * @remarks As with {@link openFile}, a scene with unsaved changes is only replaced once
 *   the confirmation is accepted.
 */
export async function openProjectBytes(
  page: Page,
  content: Buffer,
  name = 'fichier.voxstudio',
): Promise<void> {
  await openFile(page, { name, mimeType: 'application/json', buffer: content });
}

/**
 * Answers every confirmation box the page shows from now on, and keeps their questions.
 *
 * The editor asks for a confirmation before a file replaces a scene whose changes are not
 * saved in a file. Playwright dismisses a box that no test listens to, which declines the
 * replacement without a word in the test: a test that opens a file over an edited scene
 * calls this first, to say which answer it gives and to check what was asked.
 *
 * @param page - Page of the test.
 * @param answer - `accept` to answer yes to every box, `dismiss` to answer no.
 * @returns The questions asked since the call, oldest first. The array fills up as the
 *   boxes are shown: read it after the action that may ask, through `expect.poll` when
 *   nothing else tells that the box was shown.
 */
export function answerConfirmations(
  page: Page,
  answer: 'accept' | 'dismiss',
): readonly string[] {
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.message());
    void (answer === 'accept' ? dialog.accept() : dialog.dismiss());
  });
  return questions;
}

/**
 * Saves the scene with the "Enregistrer" button and reads the downloaded file.
 *
 * @param page - Page of the test.
 * @returns The suggested file name, the path on disk and the decoded document.
 */
export async function saveAndRead(
  page: Page,
): Promise<{ fileName: string; path: string; text: string; project: DecodedProject }> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  const download = await downloading;
  const path = await download.path();
  const text = await readFile(path, 'utf8');
  return {
    fileName: download.suggestedFilename(),
    path,
    text,
    project: decodeProject(text),
  };
}

/**
 * Exports the scene to `.glb` through the Exporter menu.
 *
 * @param page - Page of the test.
 * @returns The downloaded file name and bytes.
 */
export async function exportGlbFile(
  page: Page,
): Promise<{ fileName: string; path: string; bytes: Buffer }> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  const download = await downloading;
  const path = await download.path();
  return { fileName: download.suggestedFilename(), path, bytes: await readFile(path) };
}

/**
 * Waits until the footer shows a given summary ("Étape 2 / 2 · 3 voxels").
 *
 * @param page - Page of the test.
 * @param text - Text the footer must contain.
 */
export async function expectFooter(page: Page, text: string): Promise<void> {
  await expect(page.getByRole('contentinfo')).toContainText(text);
}

/**
 * Finds a message of the interface by its text, whether or not it is visible (the
 * shared `openEditor` helper hides the message region for canvas screenshots).
 *
 * @param page - Page of the test.
 * @param role - `status` for information, `alert` for errors.
 * @param text - Text the message must contain.
 * @returns The matching elements.
 */
export function message(page: Page, role: 'status' | 'alert', text: string) {
  return page.getByRole(role, { includeHidden: true }).filter({ hasText: text });
}

/** Decoded binary glTF file. */
export interface Glb {
  /** Container version in the header. */
  readonly version: number;
  /** Length declared in the header. */
  readonly declaredLength: number;
  /** JSON chunk. */
  readonly json: GltfJson;
  /** Binary chunk. */
  readonly bin: Buffer;
}

/** The parts of a glTF document that the tests read. */
export interface GltfJson {
  asset: { version: string; generator?: string };
  extras?: Record<string, unknown>;
  scene?: number;
  scenes: { nodes?: number[]; extras?: Record<string, unknown> }[];
  nodes: {
    name?: string;
    mesh?: number;
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
    extras?: Record<string, unknown>;
  }[];
  meshes: {
    name?: string;
    extras?: Record<string, unknown>;
    primitives: {
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }[];
  }[];
  materials?: { name?: string; pbrMetallicRoughness?: Record<string, unknown> }[];
  accessors: {
    bufferView: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
    normalized?: boolean;
  }[];
  bufferViews: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }[];
}

/**
 * Decodes a binary glTF file: header, JSON chunk and binary chunk.
 *
 * @param bytes - Content of the file.
 * @returns The decoded file.
 * @throws Error when the container is malformed.
 */
export function parseGlb(bytes: Buffer): Glb {
  if (bytes.subarray(0, 4).toString('latin1') !== 'glTF') throw new Error('Bad magic');
  const version = bytes.readUInt32LE(4);
  const declaredLength = bytes.readUInt32LE(8);
  let offset = 12;
  let json: GltfJson | null = null;
  let bin = Buffer.alloc(0);
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8')) as GltfJson;
    else if (type === 0x004e4942) bin = Buffer.from(data);
    offset += 8 + length;
  }
  if (json === null) throw new Error('No JSON chunk');
  return { version, declaredLength, json, bin };
}

/** Byte size of each glTF component type. */
const COMPONENT_BYTES: Readonly<Record<number, number>> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};

/** Number of components of each glTF accessor type. */
const TYPE_COMPONENTS: Readonly<Record<string, number>> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
};

/**
 * Reads an accessor as a flat array of numbers, honoring the buffer view stride.
 *
 * @param glb - Decoded file.
 * @param accessorIndex - Index in `accessors`.
 * @returns The values, `count × components` of them.
 */
export function readAccessor(glb: Glb, accessorIndex: number): number[] {
  const accessor = glb.json.accessors[accessorIndex];
  if (accessor === undefined) throw new Error(`No accessor ${String(accessorIndex)}`);
  const view = glb.json.bufferViews[accessor.bufferView];
  if (view === undefined) throw new Error('No buffer view');
  const components = TYPE_COMPONENTS[accessor.type] ?? 1;
  const size = COMPONENT_BYTES[accessor.componentType] ?? 4;
  const stride = view.byteStride ?? components * size;
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const values: number[] = [];
  for (let item = 0; item < accessor.count; item += 1) {
    for (let component = 0; component < components; component += 1) {
      const at = base + item * stride + component * size;
      switch (accessor.componentType) {
        case 5126:
          values.push(glb.bin.readFloatLE(at));
          break;
        case 5125:
          values.push(glb.bin.readUInt32LE(at));
          break;
        case 5123:
          values.push(glb.bin.readUInt16LE(at));
          break;
        case 5121:
          values.push(glb.bin.readUInt8(at));
          break;
        default:
          throw new Error(`Unsupported component type ${String(accessor.componentType)}`);
      }
    }
  }
  return values;
}

/** Sum over the primitives of a mesh of the triangles drawn by their indices. */
export function triangleCount(glb: Glb, meshIndex: number): number {
  const mesh = glb.json.meshes[meshIndex];
  if (mesh === undefined) throw new Error('No mesh');
  let count = 0;
  for (const primitive of mesh.primitives) {
    if (primitive.indices === undefined) throw new Error('Non-indexed primitive');
    count += (glb.json.accessors[primitive.indices]?.count ?? 0) / 3;
  }
  return count;
}

/**
 * Converts one 8-bit sRGB channel to the linear value glTF expects.
 *
 * @param channel - Channel, 0 to 255.
 * @returns Linear value, 0 to 1.
 */
export function srgbToLinear(channel: number): number {
  const encoded = channel / 255;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

/** What the automatic save holds. */
export interface Autosaved {
  readonly project: DecodedProject;
  readonly unsavedChanges: boolean;
}

/**
 * Reads the scene the application saved by itself in IndexedDB.
 *
 * @param page - Page of the test, with the application loaded.
 * @returns The saved scene, or `null` when nothing was saved yet.
 */
export async function readAutosave(page: Page): Promise<Autosaved | null> {
  const record = await page.evaluate(
    () =>
      new Promise<{ project: string; unsavedChanges: boolean } | null>(
        (resolve, reject) => {
          const opening = indexedDB.open('voxel-studio');
          opening.onerror = () => {
            reject(new Error('Opening the application database failed.'));
          };
          opening.onsuccess = () => {
            const database = opening.result;
            const reading = database
              .transaction('autosave')
              .objectStore('autosave')
              .get('current');
            reading.onerror = () => {
              reject(new Error('Reading the saved scene failed.'));
            };
            reading.onsuccess = () => {
              database.close();
              resolve(
                (reading.result as
                  { project: string; unsavedChanges: boolean } | undefined) ?? null,
              );
            };
          };
        },
      ),
  );
  if (record === null) return null;
  return {
    project: decodeProject(record.project),
    unsavedChanges: record.unsavedChanges,
  };
}

/**
 * Sets the hex code of the active palette color through the "Code hexadécimal" field.
 *
 * @param page - Page of the test.
 * @param hex - New color, `#RRGGBB`.
 */
export async function editActiveColorHex(page: Page, hex: string): Promise<void> {
  const field = page.getByLabel('Code hexadécimal');
  await field.fill(hex);
  await field.press('Enter');
}
