/**
 * Reader of MagicaVoxel `.vox` files. Exposes `readVox`, a pure function that turns the
 * bytes of a file into a new scene or into a typed refusal, the size limit of a file and
 * the error and warning codes. Only the first model of a file is read, and only the
 * `SIZE`, `XYZI` and `RGBA` chunks: the scene graph, layers and materials are skipped.
 * Nothing here touches the browser nor the scene being edited.
 *
 * The file is checked entirely before a scene is returned: header, chunk lengths
 * against the file, number of chunks, model size, voxel count against the chunk length
 * and the model size, voxel positions and color indexes.
 */
import {
  EMPTY_COLOR,
  FIRST_STEP,
  MAX_SCENE_SIZE,
  MIN_SCENE_SIZE,
  PALETTE_COLOR_COUNT,
  createScene,
  type Palette,
  type Scene,
  type Vec3,
  type VoxelGrid,
} from '../../scene';

import { VOX_DEFAULT_PALETTE } from './default-palette';
import {
  CHUNK_HEADER_BYTES,
  RGBA_CONTENT_BYTES,
  SIZE_CONTENT_BYTES,
  VOXEL_COUNT_BYTES,
  VOXEL_RECORD_BYTES,
  VOX_HEADER_BYTES,
  VOX_MAGIC,
  convertSize,
  voxToScenePosition,
} from './vox-format';

/**
 * Largest `.vox` file accepted, in bytes: 128 MiB. A completely filled 256³ model takes
 * 64 MiB of voxel records; the same again leaves room for the other models, the palette
 * and the scene graph of a real file, which are skipped. A bigger file is refused before
 * its content is examined.
 */
export const MAX_VOX_FILE_BYTES = 2 * MAX_SCENE_SIZE ** 3 * VOXEL_RECORD_BYTES;

/**
 * Most chunks accepted directly under `MAIN`. A file within the size limit can hold 11
 * million empty chunks of 12 bytes each, and listing them would freeze the page. A real
 * file holds about four chunks per model (its size, its voxels and the scene graph nodes
 * that place it) and a few hundred more for its palette, materials, layers, cameras and
 * render settings: 65 536 leaves room for some 16 000 models, far more than a scene made
 * by hand, and keeps the list of chunks within a few megabytes.
 */
export const MAX_VOX_CHUNK_COUNT = 65_536;

/** Why a `.vox` file was refused. */
export type VoxReadErrorCode =
  /** Bigger than {@link MAX_VOX_FILE_BYTES}. */
  | 'FILE_TOO_LARGE'
  /** The file does not start with `VOX `. */
  | 'INVALID_HEADER'
  /** The file ends before the end of what its header or a chunk announces. */
  | 'TRUNCATED_FILE'
  /** No `MAIN` chunk follows the header. */
  | 'MISSING_MAIN_CHUNK'
  /** `MAIN` holds more than {@link MAX_VOX_CHUNK_COUNT} chunks. */
  | 'TOO_MANY_CHUNKS'
  /** A chunk announces a length that does not fit its parent or its kind. */
  | 'INVALID_CHUNK_LENGTH'
  /** The file holds no model: no `SIZE` chunk followed by an `XYZI` chunk. */
  | 'MISSING_MODEL'
  /** An axis of the model size is not within 1 to 256. */
  | 'INVALID_SIZE'
  /**
   * The announced number of voxels does not match the length of the `XYZI` chunk, or is
   * greater than the number of cells of the model.
   */
  | 'INVALID_VOXEL_COUNT'
  /** A voxel lies outside the model size. */
  | 'VOXEL_OUT_OF_BOUNDS'
  /** A voxel has color index 0, which the format reserves for "empty". */
  | 'INVALID_COLOR_INDEX';

/** A refused `.vox` file. */
export interface VoxReadError {
  /** Machine-readable reason; the interface maps it to the message shown. */
  readonly code: VoxReadErrorCode;
  /** Technical explanation in English, for logs and tests; not shown to the user. */
  readonly detail: string;
}

/**
 * Something the user should know about a file that was read.
 * `MULTIPLE_MODELS`: the file holds several models and only the first one was read.
 */
export type VoxReadWarning = 'MULTIPLE_MODELS';

/** Outcome of reading a `.vox` file. */
export type VoxReadResult =
  | {
      readonly ok: true;
      /**
       * New scene built from the first model, independent of the scene being edited:
       * every voxel at step 1, a single step, the palette of the file.
       */
      readonly scene: Scene;
      /** Number of models found in the file; only the first one is in the scene. */
      readonly modelCount: number;
      /** Warnings to show with the success message; empty in the usual case. */
      readonly warnings: readonly VoxReadWarning[];
    }
  | { readonly ok: false; readonly error: VoxReadError };

/** Refusal raised while walking the file; turned into a result by `readVox`. */
class VoxRefusal extends Error {
  /** Reason of the refusal. */
  readonly code: VoxReadErrorCode;

  /**
   * Builds the refusal.
   *
   * @param code - Reason of the refusal.
   * @param detail - Technical explanation: what was found, where, and what was expected.
   */
  constructor(code: VoxReadErrorCode, detail: string) {
    super(detail);
    this.code = code;
  }
}

/** A chunk located in the file; offsets are in bytes from the start of the file. */
interface ChunkSpan {
  /** Four-character id, for example `SIZE`. */
  readonly id: string;
  /** Offset of the first byte of the content. */
  readonly contentStart: number;
  /** Length of the content. */
  readonly contentBytes: number;
  /** Length of the children chunks that follow the content. */
  readonly childrenBytes: number;
}

/** Reads the four characters of a magic or a chunk id. */
function readId(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

/**
 * Locates the chunk that starts at an offset and checks that it fits before a limit.
 *
 * @param view - Bytes of the file.
 * @param offset - Offset of the chunk header.
 * @param limit - Offset the chunk must not go past: end of the file or of its parent.
 * @param overflowCode - Code of the refusal when the chunk goes past the limit.
 * @returns The location of the chunk content and its announced lengths.
 * @throws VoxRefusal with `overflowCode` when the header or the announced lengths do not
 *   fit before the limit.
 */
function locateChunk(
  view: DataView,
  offset: number,
  limit: number,
  overflowCode: VoxReadErrorCode,
): ChunkSpan {
  const contentStart = offset + CHUNK_HEADER_BYTES;
  if (contentStart > limit) {
    throw new VoxRefusal(
      overflowCode,
      `Chunk header at byte ${String(offset)} goes past byte ${String(limit)}.`,
    );
  }
  const id = readId(view, offset);
  const contentBytes = view.getUint32(offset + 4, true);
  const childrenBytes = view.getUint32(offset + 8, true);
  if (contentStart + contentBytes + childrenBytes > limit) {
    throw new VoxRefusal(
      overflowCode,
      `Chunk "${id}" at byte ${String(offset)} announces ${String(contentBytes)} content bytes and ${String(childrenBytes)} children bytes, which goes past byte ${String(limit)}.`,
    );
  }
  return { id, contentStart, contentBytes, childrenBytes };
}

/**
 * Lists the chunks directly under `MAIN`, after checking the file header.
 *
 * @param view - Bytes of the file.
 * @returns The children of `MAIN`, in file order, at most {@link MAX_VOX_CHUNK_COUNT} of
 *   them. Their own children are not listed.
 * @throws VoxRefusal when the header is wrong, the file truncated, `MAIN` missing, a
 *   child longer than what `MAIN` announces, or the children too many: the walk stops at
 *   the first chunk past the limit.
 */
function listMainChildren(view: DataView): ChunkSpan[] {
  const magicBytes = VOX_MAGIC.length;
  if (view.byteLength < magicBytes || readId(view, 0) !== VOX_MAGIC) {
    throw new VoxRefusal('INVALID_HEADER', 'The file does not start with "VOX ".');
  }
  if (view.byteLength < VOX_HEADER_BYTES) {
    throw new VoxRefusal('TRUNCATED_FILE', 'The file ends inside its header.');
  }
  const main = locateChunk(view, VOX_HEADER_BYTES, view.byteLength, 'TRUNCATED_FILE');
  if (main.id !== 'MAIN') {
    throw new VoxRefusal(
      'MISSING_MAIN_CHUNK',
      `Expected the chunk "MAIN" after the header, found "${main.id}".`,
    );
  }
  const children: ChunkSpan[] = [];
  const end = main.contentStart + main.contentBytes + main.childrenBytes;
  let offset = main.contentStart + main.contentBytes;
  while (offset < end) {
    if (children.length === MAX_VOX_CHUNK_COUNT) {
      throw new VoxRefusal(
        'TOO_MANY_CHUNKS',
        `"MAIN" holds more than ${String(MAX_VOX_CHUNK_COUNT)} chunks.`,
      );
    }
    const child = locateChunk(view, offset, end, 'INVALID_CHUNK_LENGTH');
    children.push(child);
    offset = child.contentStart + child.contentBytes + child.childrenBytes;
  }
  return children;
}

/**
 * Reads the size of a model from its `SIZE` chunk.
 *
 * @param view - Bytes of the file.
 * @param chunk - The `SIZE` chunk.
 * @returns The size in `.vox` axes, each axis from 1 to 256.
 * @throws VoxRefusal `INVALID_CHUNK_LENGTH` when the content is not 12 bytes,
 *   `INVALID_SIZE` when an axis is out of range.
 */
function readModelSize(view: DataView, chunk: ChunkSpan): Vec3 {
  if (chunk.contentBytes !== SIZE_CONTENT_BYTES) {
    throw new VoxRefusal(
      'INVALID_CHUNK_LENGTH',
      `Chunk "SIZE" has ${String(chunk.contentBytes)} content bytes, expected ${String(SIZE_CONTENT_BYTES)}.`,
    );
  }
  const size = {
    x: view.getUint32(chunk.contentStart, true),
    y: view.getUint32(chunk.contentStart + 4, true),
    z: view.getUint32(chunk.contentStart + 8, true),
  };
  for (const length of [size.x, size.y, size.z]) {
    if (length < MIN_SCENE_SIZE || length > MAX_SCENE_SIZE) {
      throw new VoxRefusal(
        'INVALID_SIZE',
        `Model size ${String(size.x)}x${String(size.y)}x${String(size.z)} is outside ${String(MIN_SCENE_SIZE)} to ${String(MAX_SCENE_SIZE)} per axis.`,
      );
    }
  }
  return size;
}

/**
 * Reads the number of voxels announced by an `XYZI` chunk and checks it against the
 * length of the chunk and the size of the model.
 *
 * @param view - Bytes of the file.
 * @param chunk - The `XYZI` chunk.
 * @param voxSize - Size of the model, each axis from 1 to 256.
 * @returns The number of 4-byte voxel records that follow the count, at most the number
 *   of cells of the model.
 * @throws VoxRefusal `INVALID_CHUNK_LENGTH` when the chunk is too short to hold the
 *   count, `INVALID_VOXEL_COUNT` when the count does not match the content length or
 *   exceeds the number of cells of the model: a model has at most one voxel per cell, so
 *   a longer list only repeats positions, up to 33 million times in a file within the
 *   size limit.
 */
function readVoxelCount(view: DataView, chunk: ChunkSpan, voxSize: Vec3): number {
  if (chunk.contentBytes < VOXEL_COUNT_BYTES) {
    throw new VoxRefusal(
      'INVALID_CHUNK_LENGTH',
      `Chunk "XYZI" has ${String(chunk.contentBytes)} content bytes, too few for its voxel count.`,
    );
  }
  const count = view.getUint32(chunk.contentStart, true);
  if (VOXEL_COUNT_BYTES + count * VOXEL_RECORD_BYTES !== chunk.contentBytes) {
    throw new VoxRefusal(
      'INVALID_VOXEL_COUNT',
      `Chunk "XYZI" announces ${String(count)} voxels but holds ${String(chunk.contentBytes - VOXEL_COUNT_BYTES)} bytes of records.`,
    );
  }
  const cellCount = voxSize.x * voxSize.y * voxSize.z;
  if (count > cellCount) {
    throw new VoxRefusal(
      'INVALID_VOXEL_COUNT',
      `Chunk "XYZI" announces ${String(count)} voxels, more than the ${String(cellCount)} cells of the ${String(voxSize.x)}x${String(voxSize.y)}x${String(voxSize.z)} model.`,
    );
  }
  return count;
}

/**
 * Copies the voxels of an `XYZI` chunk into a grid, converted to editor axes, all at
 * step 1. A position stored twice keeps its last color.
 *
 * @param view - Bytes of the file.
 * @param chunk - The `XYZI` chunk.
 * @param voxSize - Size of the model in `.vox` axes.
 * @param grid - Empty grid of size `convertSize(voxSize)`.
 * @throws VoxRefusal `INVALID_CHUNK_LENGTH` or `INVALID_VOXEL_COUNT` when the voxel
 *   count is refused (see `readVoxelCount`), before any voxel is copied;
 *   `VOXEL_OUT_OF_BOUNDS` or `INVALID_COLOR_INDEX` on the first voxel that breaks a
 *   rule; the grid is then partly filled and must be discarded.
 */
function fillGrid(
  view: DataView,
  chunk: ChunkSpan,
  voxSize: Vec3,
  grid: VoxelGrid,
): void {
  const count = readVoxelCount(view, chunk, voxSize);
  const recordsStart = chunk.contentStart + VOXEL_COUNT_BYTES;
  for (let index = 0; index < count; index += 1) {
    const offset = recordsStart + index * VOXEL_RECORD_BYTES;
    const position = {
      x: view.getUint8(offset),
      y: view.getUint8(offset + 1),
      z: view.getUint8(offset + 2),
    };
    const color = view.getUint8(offset + 3);
    if (position.x >= voxSize.x || position.y >= voxSize.y || position.z >= voxSize.z) {
      throw new VoxRefusal(
        'VOXEL_OUT_OF_BOUNDS',
        `Voxel ${String(index)} at (${String(position.x)}, ${String(position.y)}, ${String(position.z)}) is outside the ${String(voxSize.x)}x${String(voxSize.y)}x${String(voxSize.z)} model.`,
      );
    }
    if (color === EMPTY_COLOR) {
      throw new VoxRefusal(
        'INVALID_COLOR_INDEX',
        `Voxel ${String(index)} has color index 0: expected 1 to ${String(PALETTE_COLOR_COUNT)}.`,
      );
    }
    const target = voxToScenePosition(position, voxSize);
    grid.setVoxel(target.x, target.y, target.z, color, FIRST_STEP);
  }
}

/**
 * Fills a palette with the colors of a file. The format shifts the stored colors by
 * one: entry `i − 1` of the `RGBA` chunk is the color of index `i`, and its last entry
 * is unused. The default palette of the format has no such shift.
 *
 * @param view - Bytes of the file.
 * @param chunk - The `RGBA` chunk, or `undefined` to use the default palette.
 * @param palette - Palette to fill; its 255 colors are replaced.
 * @throws VoxRefusal `INVALID_CHUNK_LENGTH` when the chunk is not 1024 bytes long.
 */
function fillPalette(
  view: DataView,
  chunk: ChunkSpan | undefined,
  palette: Palette,
): void {
  if (chunk !== undefined && chunk.contentBytes !== RGBA_CONTENT_BYTES) {
    throw new VoxRefusal(
      'INVALID_CHUNK_LENGTH',
      `Chunk "RGBA" has ${String(chunk.contentBytes)} content bytes, expected ${String(RGBA_CONTENT_BYTES)}.`,
    );
  }
  for (let index = 1; index <= PALETTE_COLOR_COUNT; index += 1) {
    const packed =
      chunk === undefined
        ? (VOX_DEFAULT_PALETTE[index] ?? 0)
        : view.getUint32(chunk.contentStart + (index - 1) * 4, true);
    palette.setColor(index, {
      r: packed & 0xff,
      g: (packed >>> 8) & 0xff,
      b: (packed >>> 16) & 0xff,
      a: packed >>> 24,
    });
  }
}

/**
 * Finds the first model of a file: the first `XYZI` chunk and the `SIZE` chunk before it.
 *
 * @param chunks - Children of `MAIN`, in file order.
 * @returns The two chunks of the model.
 * @throws VoxRefusal `MISSING_MODEL` when there is no `XYZI` chunk or no `SIZE` chunk
 *   before the first one.
 */
function findFirstModel(chunks: readonly ChunkSpan[]): {
  readonly size: ChunkSpan;
  readonly voxels: ChunkSpan;
} {
  let size: ChunkSpan | undefined;
  for (const chunk of chunks) {
    if (chunk.id === 'SIZE') size = chunk;
    if (chunk.id !== 'XYZI') continue;
    if (size === undefined) break;
    return { size, voxels: chunk };
  }
  throw new VoxRefusal(
    'MISSING_MODEL',
    'The file holds no "SIZE" chunk followed by an "XYZI" chunk.',
  );
}

/**
 * Reads a `.vox` file into a new scene.
 *
 * @param data - Bytes of the whole file.
 * @param name - Name given to the scene; the default scene name when omitted.
 * @returns The scene built from the first model, with the number of models found and a
 *   `MULTIPLE_MODELS` warning when there are several; or the refusal, with its code.
 *   Never throws on a malformed file. Any format version is accepted: versions 150 and
 *   200 share the chunks read here. Unknown chunks are skipped.
 * @remarks The scene uses the editor axes (Y up); see `vox-format.ts` for the exact
 *   correspondence. Every voxel is at step 1 and the scene has a single step. The
 *   color index of a voxel is kept as is.
 */
export function readVox(data: ArrayBuffer, name?: string): VoxReadResult {
  if (data.byteLength > MAX_VOX_FILE_BYTES) {
    return {
      ok: false,
      error: {
        code: 'FILE_TOO_LARGE',
        detail: `The file is ${String(data.byteLength)} bytes long, over the limit of ${String(MAX_VOX_FILE_BYTES)}.`,
      },
    };
  }
  const view = new DataView(data);
  try {
    const chunks = listMainChildren(view);
    const model = findFirstModel(chunks);
    const voxSize = readModelSize(view, model.size);
    const scene = createScene(convertSize(voxSize), name);
    fillGrid(view, model.voxels, voxSize, scene.grid);
    fillPalette(
      view,
      chunks.find((chunk) => chunk.id === 'RGBA'),
      scene.palette,
    );
    const modelCount = chunks.filter((chunk) => chunk.id === 'XYZI').length;
    return {
      ok: true,
      scene,
      modelCount,
      warnings: modelCount > 1 ? ['MULTIPLE_MODELS'] : [],
    };
  } catch (error) {
    if (!(error instanceof VoxRefusal)) throw error;
    return { ok: false, error: { code: error.code, detail: error.message } };
  }
}
