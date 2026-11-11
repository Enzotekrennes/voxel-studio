/**
 * File actions "Importer .vox" and "Exporter .vox" of the top bar: `importVox` reads a
 * `.vox` file chosen by the user and opens its first model as a new scene, `exportVox`
 * downloads the scene being edited as a `.vox` file. Both are handlers to pass to the
 * editor shell as `FileActions`. Also exposes `voxErrorReason`, the French wording of a
 * refused file. The format itself lives in `vox-reader.ts` and `vox-writer.ts`.
 */
import { toast } from '../../../components/ui';
import { editingStore } from '../../editing';
import type { FileActionHandler } from '../../shell';
import {
  TOO_HEAVY_REASON,
  confirmReplacingScene,
  downloadFile,
  isTooHeavyToOpen,
  markUnsavedChanges,
  pickFile,
  sceneFileName,
} from '../../storage';

import { VOX_FILE_EXTENSION } from './vox-format';
import { MAX_VOX_FILE_BYTES, readVox, type VoxReadErrorCode } from './vox-reader';
import { writeVox } from './vox-writer';

/** Media type given to the downloaded file: the format has no registered type. */
const VOX_MEDIA_TYPE = 'application/octet-stream';

/** Bytes in a mebibyte, to word the size limit. */
const BYTES_PER_MEBIBYTE = 1024 * 1024;

/** Reason given for a file that is laid out as no MagicaVoxel file is. */
const UNEXPECTED_STRUCTURE_REASON = 'structure du fichier inattendue';

/** Why a `.vox` file is refused, in French, to complete "… n'est pas lisible (…)". */
const ERROR_REASONS: Readonly<Record<VoxReadErrorCode, string>> = {
  FILE_TOO_LARGE: `fichier trop volumineux, ${String(Math.floor(MAX_VOX_FILE_BYTES / BYTES_PER_MEBIBYTE))} Mo au maximum`,
  INVALID_HEADER: "son contenu n'est pas celui d'un fichier MagicaVoxel",
  TRUNCATED_FILE: 'fichier incomplet, peut-être tronqué pendant une copie',
  MISSING_MAIN_CHUNK: UNEXPECTED_STRUCTURE_REASON,
  TOO_MANY_CHUNKS: UNEXPECTED_STRUCTURE_REASON,
  INVALID_CHUNK_LENGTH: 'un bloc du fichier annonce une longueur incohérente',
  MISSING_MODEL: 'le fichier ne contient aucun modèle',
  INVALID_SIZE: 'taille du modèle hors de 1 à 256',
  INVALID_VOXEL_COUNT: 'nombre de voxels incohérent',
  VOXEL_OUT_OF_BOUNDS: 'un voxel est en dehors du modèle',
  INVALID_COLOR_INDEX: "un voxel n'a pas de couleur",
};

/**
 * Words the reason why a `.vox` file was refused.
 *
 * @param code - Error code returned by `readVox`.
 * @returns A French phrase without capital nor final period, to put in parentheses in a
 *   message.
 */
export function voxErrorReason(code: VoxReadErrorCode): string {
  return ERROR_REASONS[code];
}

/** Tells the user that a chosen file was refused and that the scene is untouched. */
function reportRefusedFile(fileName: string, code: VoxReadErrorCode): void {
  toast.error(
    `Import impossible : « ${fileName} » n'est pas un fichier .vox lisible (${voxErrorReason(code)}). La scène en cours n'a pas été modifiée.`,
  );
}

/**
 * Tells the user that the model of a valid file is too heavy to be displayed, and that
 * the scene being edited is untouched.
 */
function reportTooHeavyFile(fileName: string): void {
  toast.error(
    `Import impossible : le modèle de « ${fileName} » est trop lourd à afficher (${TOO_HEAVY_REASON}). Simplifiez-le dans MagicaVoxel, par exemple en réduisant le nombre de voxels isolés, puis réimportez-le. La scène en cours n'a pas été modifiée.`,
  );
}

/** Words a number of voxels in French: "1 voxel", "12 voxels". */
function voxelCountText(count: number): string {
  return `${String(count)} ${count > 1 ? 'voxels' : 'voxel'}`;
}

/** Removes the `.vox` extension of a file name, whatever its case, to name the scene. */
function sceneNameFromFile(fileName: string): string {
  return fileName.toLowerCase().endsWith(VOX_FILE_EXTENSION)
    ? fileName.slice(0, -VOX_FILE_EXTENSION.length)
    : fileName;
}

/**
 * Lets the user choose a `.vox` file and opens its first model in place of the scene
 * being edited. Ready to be passed to `EditorShell` as the `importVox` file action.
 *
 * @returns A promise settled once the scene is open, the file refused, the replacement
 *   declined or the picker closed without a choice.
 * @throws Error (rejected promise) when the browser cannot read the chosen file; the
 *   shell reports it as an unexpected error.
 * @remarks The file is validated entirely before the scene being edited is replaced: on
 *   any error, a message says why and the current scene is left untouched. The same
 *   goes for a valid file whose model is too heavy to be displayed (`isTooHeavyToOpen`
 *   of the storage feature): it is refused before anything is meshed, and neither the
 *   current scene nor its automatic save changes. When the current scene has changes
 *   not saved in a file, the user is asked to confirm its replacement. On success,
 *   replaces the session of the editing store (undo history
 *   included) with a scene named after the file, every voxel at step 1; marks it as
 *   not saved in a project file; shows the number of voxels imported, as a warning when
 *   the file held several models, of which only the first is read. Files bigger than
 *   `MAX_VOX_FILE_BYTES` are refused without being read.
 */
export const importVox: FileActionHandler = async () => {
  const file = await pickFile(VOX_FILE_EXTENSION);
  if (file === null) return;
  if (file.size > MAX_VOX_FILE_BYTES) {
    reportRefusedFile(file.name, 'FILE_TOO_LARGE');
    return;
  }
  const result = readVox(await file.arrayBuffer(), sceneNameFromFile(file.name));
  if (!result.ok) {
    console.warn(`.vox file "${file.name}" refused.`, result.error);
    reportRefusedFile(file.name, result.error.code);
    return;
  }
  if (isTooHeavyToOpen(result.scene.grid)) {
    console.warn(`.vox file "${file.name}" refused: its model is too heavy.`);
    reportTooHeavyFile(file.name);
    return;
  }
  if (!confirmReplacingScene(file.name)) return;
  editingStore.getState().openScene(result.scene);
  markUnsavedChanges();
  const imported = `« ${file.name} » importé · ${voxelCountText(result.scene.grid.voxelCount)}`;
  if (result.warnings.includes('MULTIPLE_MODELS')) {
    toast.warning(
      `${imported}. Le fichier contient ${String(result.modelCount)} modèles : seul le premier a été importé.`,
      { persistent: true },
    );
    return;
  }
  toast.success(`${imported}.`);
};

/**
 * Downloads the scene being edited as `<scene name>.vox`. Ready to be passed to
 * `EditorShell` as the `exportVox` file action.
 *
 * @param context - Context of the file action; only its scene is read.
 * @remarks Starts a download and shows a message with the number of voxels written; the
 *   message adds that the build steps are not kept when the scene has more than one. On
 *   an empty scene, no file is produced and a message says so. The scene is not marked
 *   as saved: a `.vox` file is not a project file.
 */
export const exportVox: FileActionHandler = ({ scene }) => {
  const result = writeVox(scene);
  if (!result.ok) {
    toast.info('La scène est vide : rien à exporter.');
    return;
  }
  const fileName = sceneFileName(scene.name, VOX_FILE_EXTENSION);
  downloadFile(result.data, fileName, VOX_MEDIA_TYPE);
  const exported = `« ${fileName} » exporté · ${voxelCountText(result.voxelCount)}.`;
  toast.success(
    scene.stepCount > 1
      ? `${exported} Les étapes ne sont pas conservées dans un fichier .vox.`
      : exported,
  );
};
