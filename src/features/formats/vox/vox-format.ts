/**
 * What the reader and the writer of `.vox` files share: the constants of the binary
 * layout (MagicaVoxel format, version 150) and the conversion between the axes of a
 * `.vox` model and those of the editor. Reads and writes no file itself: see
 * `vox-reader.ts` and `vox-writer.ts`.
 *
 * Axis correspondence. A `.vox` model has its Z axis up; the editor has its Y axis up.
 * Both are right-handed, so the conversion is a quarter turn around X, shifted to keep
 * coordinates positive:
 *
 * | `.vox` (Z up)   | editor (Y up)                    |
 * | --------------- | -------------------------------- |
 * | `x`             | `x`                              |
 * | `z` (height)    | `y` (height)                     |
 * | `y`             | `z = (vox size y) − 1 − (vox y)` |
 * | size `(a, b, c)`| size `(a, c, b)`                 |
 *
 * The model is not mirrored, and it has the same orientation in MagicaVoxel as the
 * `.glb` export of the same scene has in Blender (which maps glTF `-z` to its `y`).
 */
import type { Vec3 } from '../../scene';

/** Extension of a `.vox` file, dot included. */
export const VOX_FILE_EXTENSION = '.vox';

/** First four bytes of every `.vox` file. */
export const VOX_MAGIC = 'VOX ';

/** Format version written in the files: the one described by the specification. */
export const VOX_VERSION = 150;

/** Bytes of the file header: the magic and the version number. */
export const VOX_HEADER_BYTES = 8;

/** Bytes of a chunk header: id, content length and children length, 4 bytes each. */
export const CHUNK_HEADER_BYTES = 12;

/** Content length of a `SIZE` chunk: three 32-bit integers. */
export const SIZE_CONTENT_BYTES = 12;

/** Bytes of one voxel record in an `XYZI` chunk: x, y, z and color index. */
export const VOXEL_RECORD_BYTES = 4;

/** Bytes of the voxel count that starts the content of an `XYZI` chunk. */
export const VOXEL_COUNT_BYTES = 4;

/** Number of colors stored in an `RGBA` chunk, the unused last one included. */
export const RGBA_ENTRY_COUNT = 256;

/** Content length of an `RGBA` chunk: 256 colors of 4 bytes. */
export const RGBA_CONTENT_BYTES = RGBA_ENTRY_COUNT * 4;

/**
 * Converts the size of a model between the two axis conventions. The same swap of the
 * second and third axes works in both directions.
 *
 * @param size - Size in voxels, in `.vox` axes or in editor axes.
 * @returns The same size expressed in the other convention.
 */
export function convertSize(size: Vec3): Vec3 {
  return { x: size.x, y: size.z, z: size.y };
}

/**
 * Converts the position of a voxel from `.vox` axes to editor axes.
 *
 * @param position - Position in the `.vox` model, inside `voxSize`.
 * @param voxSize - Size of the model as stored in its `SIZE` chunk.
 * @returns The position in the editor grid, whose size is `convertSize(voxSize)`.
 */
export function voxToScenePosition(position: Vec3, voxSize: Vec3): Vec3 {
  return { x: position.x, y: position.z, z: voxSize.y - 1 - position.y };
}

/**
 * Converts the position of a voxel from editor axes to `.vox` axes; inverse of
 * {@link voxToScenePosition}.
 *
 * @param position - Position in the editor grid, inside `sceneSize`.
 * @param sceneSize - Size of the editor grid.
 * @returns The position in the `.vox` model, whose size is `convertSize(sceneSize)`.
 */
export function sceneToVoxPosition(position: Vec3, sceneSize: Vec3): Vec3 {
  return { x: position.x, y: sceneSize.z - 1 - position.z, z: position.y };
}
