/**
 * Public API of the `.vox` format (MagicaVoxel): the file actions to plug into the
 * editor shell, the reading and writing of a file, and the limits and error codes of
 * the format. Other features import from here only.
 *
 * @module
 */
export { exportVox, importVox, voxErrorReason } from './vox-actions';
export { VOX_FILE_EXTENSION, VOX_VERSION } from './vox-format';
export {
  MAX_VOX_CHUNK_COUNT,
  MAX_VOX_FILE_BYTES,
  readVox,
  type VoxReadError,
  type VoxReadErrorCode,
  type VoxReadResult,
  type VoxReadWarning,
} from './vox-reader';
export { writeVox, type VoxWriteResult } from './vox-writer';
