/**
 * Writer of MagicaVoxel `.vox` files. Exposes `writeVox`, a pure function that turns a
 * scene into the bytes of a version 150 file made of one model: `MAIN` holding `SIZE`,
 * `XYZI` and `RGBA`. The build steps of the scene have no place in this format and are
 * not written. Nothing here touches the browser: the download is done by
 * `vox-actions.ts`.
 */
import { PALETTE_COLOR_COUNT, type Scene } from '../../scene';

import {
  CHUNK_HEADER_BYTES,
  RGBA_CONTENT_BYTES,
  SIZE_CONTENT_BYTES,
  VOXEL_COUNT_BYTES,
  VOXEL_RECORD_BYTES,
  VOX_HEADER_BYTES,
  VOX_MAGIC,
  VOX_VERSION,
  convertSize,
  sceneToVoxPosition,
} from './vox-format';

/** Outcome of writing a `.vox` file. */
export type VoxWriteResult =
  | {
      readonly ok: true;
      /** Content of the `.vox` file. */
      readonly data: ArrayBuffer;
      /** Number of voxels written to the file. */
      readonly voxelCount: number;
    }
  | {
      readonly ok: false;
      /** `EMPTY_SCENE`: the scene holds no voxel, so there is nothing to export. */
      readonly error: 'EMPTY_SCENE';
    };

/**
 * Writes the header of a chunk.
 *
 * @param view - Bytes of the file being written.
 * @param offset - Offset of the chunk header.
 * @param id - Four-character id of the chunk.
 * @param contentBytes - Length of the chunk content.
 * @param childrenBytes - Length of the children chunks.
 * @returns The offset of the first byte after the header.
 */
function writeChunkHeader(
  view: DataView,
  offset: number,
  id: string,
  contentBytes: number,
  childrenBytes: number,
): number {
  writeId(view, offset, id);
  view.setUint32(offset + 4, contentBytes, true);
  view.setUint32(offset + 8, childrenBytes, true);
  return offset + CHUNK_HEADER_BYTES;
}

/** Writes the four characters of a magic or a chunk id. */
function writeId(view: DataView, offset: number, id: string): void {
  for (let index = 0; index < id.length; index += 1) {
    view.setUint8(offset + index, id.charCodeAt(index));
  }
}

/**
 * Writes a scene as a `.vox` file readable by MagicaVoxel.
 *
 * @param scene - Scene to write; it is only read.
 * @returns The bytes of the file and the number of voxels written, or `EMPTY_SCENE`
 *   when the scene holds no voxel (no file is produced).
 * @remarks Positions are converted to the `.vox` axes (Z up); see `vox-format.ts` for
 *   the exact correspondence. The color index of each voxel is kept, and color `i` of
 *   the palette is stored as entry `i − 1` of the `RGBA` chunk, as the format requires;
 *   the last entry is unused and left at zero. Build steps are not written.
 */
export function writeVox(scene: Scene): VoxWriteResult {
  const { grid, palette } = scene;
  const voxelCount = grid.voxelCount;
  if (voxelCount === 0) return { ok: false, error: 'EMPTY_SCENE' };

  const voxelsContentBytes = VOXEL_COUNT_BYTES + voxelCount * VOXEL_RECORD_BYTES;
  const childrenBytes =
    3 * CHUNK_HEADER_BYTES + SIZE_CONTENT_BYTES + voxelsContentBytes + RGBA_CONTENT_BYTES;
  const data = new ArrayBuffer(VOX_HEADER_BYTES + CHUNK_HEADER_BYTES + childrenBytes);
  const view = new DataView(data);

  writeId(view, 0, VOX_MAGIC);
  view.setUint32(4, VOX_VERSION, true);
  let offset = writeChunkHeader(view, VOX_HEADER_BYTES, 'MAIN', 0, childrenBytes);

  offset = writeChunkHeader(view, offset, 'SIZE', SIZE_CONTENT_BYTES, 0);
  const voxSize = convertSize(grid.size);
  view.setUint32(offset, voxSize.x, true);
  view.setUint32(offset + 4, voxSize.y, true);
  view.setUint32(offset + 8, voxSize.z, true);
  offset += SIZE_CONTENT_BYTES;

  offset = writeChunkHeader(view, offset, 'XYZI', voxelsContentBytes, 0);
  view.setUint32(offset, voxelCount, true);
  offset += VOXEL_COUNT_BYTES;
  for (const voxel of grid.filledVoxels()) {
    const position = sceneToVoxPosition(voxel, grid.size);
    view.setUint8(offset, position.x);
    view.setUint8(offset + 1, position.y);
    view.setUint8(offset + 2, position.z);
    view.setUint8(offset + 3, voxel.color);
    offset += VOXEL_RECORD_BYTES;
  }

  offset = writeChunkHeader(view, offset, 'RGBA', RGBA_CONTENT_BYTES, 0);
  for (let index = 1; index <= PALETTE_COLOR_COUNT; index += 1) {
    const color = palette.getColor(index);
    const entry = offset + (index - 1) * 4;
    view.setUint8(entry, color.r);
    view.setUint8(entry + 1, color.g);
    view.setUint8(entry + 2, color.b);
    view.setUint8(entry + 3, color.a);
  }
  return { ok: true, data, voxelCount };
}
