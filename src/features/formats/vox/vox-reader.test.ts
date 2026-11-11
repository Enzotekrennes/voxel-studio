/**
 * Unit tests of the `.vox` reader against files assembled by hand from the format
 * specification: the reference file (positions after the axis conversion, colors with
 * the palette shift), skipped chunks, the default palette, several models, and every
 * refusal (header, truncation, chunk lengths, number of chunks, size, voxel count against
 * the chunk and against the model, bounds, color index).
 */
import { expect, test } from 'vitest';

import type { FilledVoxel } from '../../scene';

import {
  chunk,
  int32,
  referencePalette,
  referenceVoxBytes,
  sizeChunk,
  toBuffer,
  voxFile,
  voxelsChunk,
} from './test-support';
import {
  MAX_VOX_CHUNK_COUNT,
  MAX_VOX_FILE_BYTES,
  readVox,
  type VoxReadResult,
} from './vox-reader';

/** Error code of a refused file, or `undefined` when the file was read. */
function refusalCode(result: VoxReadResult): string | undefined {
  return result.ok ? undefined : result.error.code;
}

/** Voxels of a read scene, in a stable order. */
function sortedVoxels(result: VoxReadResult): FilledVoxel[] {
  if (!result.ok) throw new Error(`File refused: ${result.error.detail}`);
  return [...result.scene.grid.filledVoxels()].sort(
    (a, b) => a.x - b.x || a.y - b.y || a.z - b.z,
  );
}

test('the reference file is read with its voxels converted to the editor axes', () => {
  const result = readVox(toBuffer(referenceVoxBytes()), 'Phare');

  if (!result.ok) throw new Error(result.error.detail);
  // .vox size (3, 4, 5) with Z up becomes (3, 5, 4) with Y up.
  expect(result.scene.grid.size).toEqual({ x: 3, y: 5, z: 4 });
  expect(sortedVoxels(result)).toEqual([
    // .vox (0, 3, 0): far end of the .vox y axis, hence z = 4 - 1 - 3 = 0.
    { x: 0, y: 0, z: 0, color: 2, step: 1 },
    // .vox (0, 0, 4): top of the model, hence y = 4; z = 4 - 1 - 0 = 3.
    { x: 0, y: 4, z: 3, color: 255, step: 1 },
    // .vox (2, 0, 0): x is kept.
    { x: 2, y: 0, z: 3, color: 1, step: 1 },
  ]);
  expect(result.scene.name).toBe('Phare');
  expect(result.scene.stepCount).toBe(1);
  expect(result.scene.currentStep).toBe(1);
  expect(result.modelCount).toBe(1);
  expect(result.warnings).toEqual([]);
});

test('color index i takes entry i - 1 of the RGBA chunk', () => {
  const result = readVox(toBuffer(referenceVoxBytes()));

  if (!result.ok) throw new Error(result.error.detail);
  const { palette } = result.scene;
  expect(palette.getColor(1)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
  expect(palette.getColor(2)).toEqual({ r: 0, g: 255, b: 0, a: 255 });
  expect(palette.getColor(3)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  // The last usable index reads entry 254, not the unused entry 255.
  expect(palette.getColor(255)).toEqual({ r: 10, g: 20, b: 30, a: 255 });
});

test('chunks other than SIZE, XYZI and RGBA are skipped, children included', () => {
  const transform = [
    ...Array.from('nTRN', (character) => character.charCodeAt(0)),
    // 4 bytes of content and 6 bytes of children, all to skip.
    ...int32(4, 6),
    ...[1, 2, 3, 4],
    ...[5, 6, 7, 8, 9, 10],
  ];
  const result = readVox(
    voxFile(
      chunk('PACK', int32(1)),
      sizeChunk(2, 2, 2),
      voxelsChunk([1, 1, 1, 7]),
      transform,
      chunk('nGRP', [0, 0, 0, 0]),
      chunk('nSHP', [0, 0]),
      chunk('LAYR', []),
      chunk('RGBA', referencePalette()),
      chunk('MATL', [1, 2, 3]),
    ),
  );

  expect(sortedVoxels(result)).toEqual([{ x: 1, y: 1, z: 0, color: 7, step: 1 }]);
  expect(result.ok && result.scene.palette.getColor(1)).toEqual({
    r: 255,
    g: 0,
    b: 0,
    a: 255,
  });
  expect(result.ok && result.warnings).toEqual([]);
});

test('a file without RGBA chunk gets the default palette of the format', () => {
  const result = readVox(voxFile(sizeChunk(1, 1, 1), voxelsChunk([0, 0, 0, 1])));

  if (!result.ok) throw new Error(result.error.detail);
  const { palette } = result.scene;
  // Entries 1, 2, 216, 217 and 255 of the table of the specification (0xAABBGGRR).
  expect(palette.getColor(1)).toEqual({ r: 0xff, g: 0xff, b: 0xff, a: 0xff });
  expect(palette.getColor(2)).toEqual({ r: 0xff, g: 0xff, b: 0xcc, a: 0xff });
  expect(palette.getColor(216)).toEqual({ r: 0xee, g: 0x00, b: 0x00, a: 0xff });
  expect(palette.getColor(217)).toEqual({ r: 0xdd, g: 0x00, b: 0x00, a: 0xff });
  expect(palette.getColor(255)).toEqual({ r: 0x11, g: 0x11, b: 0x11, a: 0xff });
});

test('only the first model of a file with several is read, with a warning', () => {
  const result = readVox(
    voxFile(
      sizeChunk(2, 3, 4),
      voxelsChunk([1, 0, 0, 5]),
      sizeChunk(8, 8, 8),
      voxelsChunk([7, 7, 7, 6], [6, 6, 6, 6]),
      sizeChunk(1, 1, 1),
      voxelsChunk([0, 0, 0, 9]),
    ),
  );

  if (!result.ok) throw new Error(result.error.detail);
  expect(result.scene.grid.size).toEqual({ x: 2, y: 4, z: 3 });
  expect(sortedVoxels(result)).toEqual([{ x: 1, y: 0, z: 2, color: 5, step: 1 }]);
  expect(result.modelCount).toBe(3);
  expect(result.warnings).toEqual(['MULTIPLE_MODELS']);
});

test('a model without voxel and a position stored twice are accepted', () => {
  expect(sortedVoxels(readVox(voxFile(sizeChunk(1, 1, 1), voxelsChunk())))).toEqual([]);
  // Two records for two cells: the count fits the model, the position is repeated.
  expect(
    sortedVoxels(
      readVox(voxFile(sizeChunk(2, 1, 1), voxelsChunk([0, 0, 0, 3], [0, 0, 0, 4]))),
    ),
  ).toEqual([{ x: 0, y: 0, z: 0, color: 4, step: 1 }]);
});

test('a model holding more voxels than it has cells is refused for its voxel count', () => {
  // The count matches the length of the chunk, so only the model size can refuse it.
  const result = readVox(
    voxFile(sizeChunk(1, 1, 2), voxelsChunk([0, 0, 0, 3], [0, 0, 1, 3], [0, 0, 0, 4])),
  );

  expect(refusalCode(result)).toBe('INVALID_VOXEL_COUNT');
  expect(!result.ok && result.error.detail).toContain('more than the 2 cells');
});

test('a model holding exactly one voxel per cell is accepted', () => {
  const result = readVox(
    voxFile(sizeChunk(1, 1, 2), voxelsChunk([0, 0, 0, 3], [0, 0, 1, 3])),
  );

  expect(sortedVoxels(result)).toHaveLength(2);
});

/**
 * Builds a file whose `MAIN` chunk holds a one-voxel model followed by empty chunks.
 *
 * @param emptyChunkCount - Number of chunks without content put after the model.
 * @returns The file; `MAIN` then holds `emptyChunkCount + 2` chunks.
 */
function modelFollowedByEmptyChunks(emptyChunkCount: number): ArrayBuffer {
  const model = voxFile(sizeChunk(1, 1, 1), voxelsChunk([0, 0, 0, 1]));
  const chunkHeaderBytes = 12;
  const file = new Uint8Array(model.byteLength + emptyChunkCount * chunkHeaderBytes);
  file.set(new Uint8Array(model));
  const view = new DataView(file.buffer);
  // Children length of "MAIN", after the 8-byte file header, the id and the content length.
  view.setUint32(16, view.getUint32(16, true) + emptyChunkCount * chunkHeaderBytes, true);
  const note = Array.from('NOTE', (character) => character.charCodeAt(0));
  for (let index = 0; index < emptyChunkCount; index += 1) {
    // Id only: the content and children lengths stay at zero.
    file.set(note, model.byteLength + index * chunkHeaderBytes);
  }
  return file.buffer;
}

test('a file stuffed with more chunks than the limit is refused', () => {
  // Without a limit, a 128 MiB file of empty chunks lists 11 million of them.
  const result = readVox(modelFollowedByEmptyChunks(MAX_VOX_CHUNK_COUNT - 1));

  expect(refusalCode(result)).toBe('TOO_MANY_CHUNKS');
});

test('a file holding exactly as many chunks as the limit is read', () => {
  const result = readVox(modelFollowedByEmptyChunks(MAX_VOX_CHUNK_COUNT - 2));

  expect(sortedVoxels(result)).toEqual([{ x: 0, y: 0, z: 0, color: 1, step: 1 }]);
});

test('the reference file cut at any length is refused as truncated', () => {
  const bytes = referenceVoxBytes();
  const codes = new Set<string | undefined>();
  for (let length = 4; length < bytes.length; length += 1) {
    codes.add(refusalCode(readVox(toBuffer(bytes.subarray(0, length)))));
  }

  expect([...codes]).toEqual(['TRUNCATED_FILE']);
});

test.each([
  ['an empty file', []],
  ['a file cut inside its magic', [0x56, 0x4f, 0x58]],
  ['another magic', [0x56, 0x4f, 0x58, 0x58, 0x96, 0, 0, 0]],
  ['a JSON document', Array.from('{"version":1,"size":{}}', (c) => c.charCodeAt(0))],
])('%s is refused for its header', (_case, bytes) => {
  expect(refusalCode(readVox(toBuffer(Uint8Array.from(bytes))))).toBe('INVALID_HEADER');
});

test('a file whose first chunk is not MAIN is refused', () => {
  const bytes = referenceVoxBytes();
  bytes.set([0x4c, 0x49, 0x53, 0x54], 8);

  expect(refusalCode(readVox(toBuffer(bytes)))).toBe('MISSING_MAIN_CHUNK');
});

test.each([
  [
    'a SIZE chunk of 16 bytes',
    voxFile(chunk('SIZE', int32(1, 1, 1, 1)), voxelsChunk([0, 0, 0, 1])),
  ],
  [
    'a chunk announcing more than MAIN holds',
    voxFile(sizeChunk(1, 1, 1), chunk('XYZI', int32(1, 0), 4000)),
  ],
  [
    'a chunk header cut by the end of MAIN',
    voxFile(sizeChunk(1, 1, 1), voxelsChunk([0, 0, 0, 1]), [0x52, 0x47, 0x42]),
  ],
  [
    'an RGBA chunk of 1000 bytes',
    voxFile(
      sizeChunk(1, 1, 1),
      voxelsChunk([0, 0, 0, 1]),
      chunk('RGBA', new Uint8Array(1000)),
    ),
  ],
  [
    'an XYZI chunk too short for its count',
    voxFile(sizeChunk(1, 1, 1), chunk('XYZI', [1, 0])),
  ],
])('%s is refused for its length', (_case, file) => {
  expect(refusalCode(readVox(file))).toBe('INVALID_CHUNK_LENGTH');
});

test.each([
  ['more voxels announced than stored', [...int32(3), 0, 0, 0, 1]],
  ['fewer voxels announced than stored', [...int32(1), 0, 0, 0, 1, 1, 0, 0, 1]],
  ['a record cut short', [...int32(1), 0, 0]],
  ['a count that overflows the length', int32(0xffffffff)],
])('%s is refused for its voxel count', (_case, content) => {
  const file = voxFile(sizeChunk(2, 2, 2), chunk('XYZI', content));

  expect(refusalCode(readVox(file))).toBe('INVALID_VOXEL_COUNT');
});

test.each([
  ['x', [3, 0, 0, 1]],
  ['y', [0, 4, 0, 1]],
  ['z', [0, 0, 5, 1]],
] as const)('a voxel outside the model on %s is refused', (_axis, voxel) => {
  const file = voxFile(sizeChunk(3, 4, 5), voxelsChunk([2, 3, 4, 1], voxel));

  expect(refusalCode(readVox(file))).toBe('VOXEL_OUT_OF_BOUNDS');
});

test('a voxel of color index 0 is refused', () => {
  const file = voxFile(sizeChunk(2, 2, 2), voxelsChunk([0, 0, 0, 0]));

  expect(refusalCode(readVox(file))).toBe('INVALID_COLOR_INDEX');
});

test.each([
  [0, 1, 1],
  [1, 257, 1],
  [1, 1, 0xffffffff],
])('a model of size %i x %i x %i is refused', (x, y, z) => {
  const file = voxFile(sizeChunk(x, y, z), voxelsChunk());

  expect(refusalCode(readVox(file))).toBe('INVALID_SIZE');
});

test('a model of 256 on each axis is accepted up to its last cell', () => {
  const result = readVox(
    voxFile(sizeChunk(256, 256, 256), voxelsChunk([255, 255, 255, 1])),
  );

  expect(sortedVoxels(result)).toEqual([{ x: 255, y: 255, z: 0, color: 1, step: 1 }]);
});

test.each([
  ['no chunk under MAIN', voxFile()],
  ['a palette only', voxFile(chunk('RGBA', referencePalette()))],
  ['a size without voxels', voxFile(sizeChunk(1, 1, 1))],
  ['voxels before any size', voxFile(voxelsChunk([0, 0, 0, 1]), sizeChunk(1, 1, 1))],
])('a file with %s is refused for its missing model', (_case, file) => {
  expect(refusalCode(readVox(file))).toBe('MISSING_MODEL');
});

test('a file over the size limit is refused without being examined', () => {
  const result = readVox(new ArrayBuffer(MAX_VOX_FILE_BYTES + 1));

  expect(refusalCode(result)).toBe('FILE_TOO_LARGE');
});
