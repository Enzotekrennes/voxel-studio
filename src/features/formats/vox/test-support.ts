/**
 * Helpers shared by the unit tests of the `.vox` format: a reference file written byte
 * by byte from the format specification, and small builders to assemble other files
 * chunk by chunk. They do not use the writer of the application, so that the reader is
 * not only tested against it. Not part of the public API.
 */

/** Length of the palette chunk content: 256 colors of 4 bytes. */
const PALETTE_BYTES = 1024;

/**
 * Palette content of the reference file: entry 0 is red, entry 1 green, entry 254 a
 * dark blue-gray, and the unused entry 255 holds a value no color index must return.
 *
 * @returns The 1024 bytes of an `RGBA` chunk content.
 */
export function referencePalette(): Uint8Array {
  const palette = new Uint8Array(PALETTE_BYTES);
  palette.set([255, 0, 0, 255], 0);
  palette.set([0, 255, 0, 255], 4);
  palette.set([10, 20, 30, 255], 254 * 4);
  palette.set([9, 9, 9, 9], 255 * 4);
  return palette;
}

/**
 * Bytes of the reference file up to and including the header of its `RGBA` chunk:
 * one model of size 3 × 4 × 5 (`.vox` axes) holding three voxels, each off-center on
 * one axis: (2, 0, 0) of color 1, (0, 3, 0) of color 2 and (0, 0, 4) of color 255.
 */
const REFERENCE_BYTES_BEFORE_PALETTE: readonly number[] = [
  // "VOX ", version 150
  0x56, 0x4f, 0x58, 0x20, 0x96, 0x00, 0x00, 0x00,
  // "MAIN": no content, 1088 bytes of children (24 + 28 + 1036)
  0x4d, 0x41, 0x49, 0x4e, 0x00, 0x00, 0x00, 0x00, 0x40, 0x04, 0x00, 0x00,
  // "SIZE": 12 bytes of content, no children
  0x53, 0x49, 0x5a, 0x45, 0x0c, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  // size x = 3, y = 4, z = 5
  0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x00,
  // "XYZI": 16 bytes of content, no children
  0x58, 0x59, 0x5a, 0x49, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  // 3 voxels
  0x03, 0x00, 0x00, 0x00,
  // x, y, z, color index
  0x02, 0x00, 0x00, 0x01, 0x00, 0x03, 0x00, 0x02, 0x00, 0x00, 0x04, 0xff,
  // "RGBA": 1024 bytes of content, no children
  0x52, 0x47, 0x42, 0x41, 0x00, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
];

/**
 * Builds the reference `.vox` file: the bytes above followed by the reference palette.
 *
 * @returns The 1108 bytes of the file, in a buffer the caller may modify.
 */
export function referenceVoxBytes(): Uint8Array {
  const bytes = new Uint8Array(REFERENCE_BYTES_BEFORE_PALETTE.length + PALETTE_BYTES);
  bytes.set(REFERENCE_BYTES_BEFORE_PALETTE, 0);
  bytes.set(referencePalette(), REFERENCE_BYTES_BEFORE_PALETTE.length);
  return bytes;
}

/**
 * Copies bytes into a buffer of their own, as `readVox` expects.
 *
 * @param bytes - Bytes of a file.
 * @returns A new `ArrayBuffer` holding exactly these bytes.
 */
export function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

/**
 * Encodes 32-bit integers in little endian, as the format stores them.
 *
 * @param values - Integers from 0 to 2³² − 1.
 * @returns Four bytes per value.
 */
export function int32(...values: number[]): number[] {
  return values.flatMap((value) => [
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    value >>> 24,
  ]);
}

/**
 * Builds a chunk without children.
 *
 * @param id - Four-character chunk id.
 * @param content - Bytes of the content.
 * @param announcedBytes - Content length written in the header; the real length by
 *   default. Pass another value to build an inconsistent chunk.
 * @returns The bytes of the chunk, header included.
 */
export function chunk(
  id: string,
  content: ArrayLike<number>,
  announcedBytes: number = content.length,
): number[] {
  return [
    ...Array.from(id, (character) => character.charCodeAt(0)),
    ...int32(announcedBytes, 0),
    ...Array.from(content),
  ];
}

/**
 * Builds a `SIZE` chunk.
 *
 * @param x - Size on the `.vox` x axis.
 * @param y - Size on the `.vox` y axis.
 * @param z - Size on the `.vox` z axis (height).
 * @returns The bytes of the chunk.
 */
export function sizeChunk(x: number, y: number, z: number): number[] {
  return chunk('SIZE', int32(x, y, z));
}

/**
 * Builds an `XYZI` chunk.
 *
 * @param voxels - Records `[x, y, z, color index]` in `.vox` axes.
 * @returns The bytes of the chunk.
 */
export function voxelsChunk(
  ...voxels: (readonly [number, number, number, number])[]
): number[] {
  return chunk('XYZI', [...int32(voxels.length), ...voxels.flat()]);
}

/**
 * Builds a whole file from the chunks to put under `MAIN`.
 *
 * @param children - Chunks, in file order.
 * @returns The file: header, `MAIN` announcing the length of the children, children.
 */
export function voxFile(...children: number[][]): ArrayBuffer {
  const body = children.flat();
  return toBuffer(
    Uint8Array.from([
      ...Array.from('VOX ', (character) => character.charCodeAt(0)),
      ...int32(150),
      ...Array.from('MAIN', (character) => character.charCodeAt(0)),
      ...int32(0, body.length),
      ...body,
    ]),
  );
}
