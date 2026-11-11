/**
 * File actions "Ouvrir" and "Enregistrer" of the top bar: `openProject` reads a
 * `.voxstudio` file chosen by the user and opens its scene, `saveProject` downloads the
 * scene being edited as a `.voxstudio` file. Both are handlers to pass to the editor
 * shell as `FileActions`. Also exposes `projectErrorReason`, the French wording of a
 * refused file. The format itself lives in `project-file.ts`, the weight limit of an
 * opened scene in `scene-weight.ts`.
 */
import { toast } from '../../components/ui';
import { editingStore } from '../editing';
import type { FileActionHandler } from '../shell';

import { downloadFile, pickFile, sceneFileName } from './file-transfer';
import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_EXTENSION,
  parseProject,
  serializeProject,
  type ProjectFileErrorCode,
} from './project-file';
import { confirmReplacingScene } from './replace-confirmation';
import { markSavedToFile } from './save-status';
import { TOO_HEAVY_REASON, isTooHeavyToOpen } from './scene-weight';

/** Media type given to the downloaded project file: its content is JSON. */
const PROJECT_MEDIA_TYPE = 'application/json';

/** Bytes in a mebibyte, to word the size limit. */
const BYTES_PER_MEBIBYTE = 1024 * 1024;

/** Why a project file is refused, in French, to complete "… n'est pas lisible (…)". */
const ERROR_REASONS: Readonly<Record<ProjectFileErrorCode, string>> = {
  FILE_TOO_LARGE: `fichier trop volumineux, ${String(Math.floor(MAX_PROJECT_FILE_BYTES / BYTES_PER_MEBIBYTE))} Mo au maximum`,
  INVALID_JSON: "son contenu n'est pas celui d'un fichier Voxel Studio",
  UNSUPPORTED_VERSION:
    'version de format inconnue, peut-être écrite par une version plus récente de Voxel Studio',
  INVALID_STRUCTURE: 'des informations attendues sont absentes',
  INVALID_SIZE: 'taille de grille hors de 1 à 256',
  INVALID_PALETTE: 'palette incomplète ou couleurs invalides',
  INVALID_STEPS: "numéros d'étape incohérents",
  INVALID_BASE64: 'données de voxels endommagées',
  INVALID_VOXEL_DATA_LENGTH: 'données de voxels incomplètes',
  VOXEL_OUT_OF_BOUNDS: 'un voxel est en dehors de la grille',
  INVALID_VOXEL_COLOR: "un voxel n'a pas de couleur",
  INVALID_VOXEL_STEP: "un voxel appartient à une étape qui n'existe pas",
  DUPLICATE_VOXEL: 'deux voxels occupent la même position',
};

/**
 * Words the reason why a project file was refused.
 *
 * @param code - Error code returned by `parseProject`.
 * @returns A French phrase without capital nor final period, to put in parentheses in a
 *   message.
 */
export function projectErrorReason(code: ProjectFileErrorCode): string {
  return ERROR_REASONS[code];
}

/** Tells the user that a chosen file was refused and that the scene is untouched. */
function reportRefusedFile(fileName: string, code: ProjectFileErrorCode): void {
  toast.error(
    `Ouverture impossible : « ${fileName} » n'est pas un fichier .voxstudio lisible (${projectErrorReason(code)}). La scène en cours n'a pas été modifiée.`,
  );
}

/**
 * Tells the user that the scene of a valid file is too heavy to be displayed, and that
 * the scene being edited is untouched.
 */
function reportTooHeavyFile(fileName: string): void {
  toast.error(
    `Ouverture impossible : la scène de « ${fileName} » est trop lourde à afficher (${TOO_HEAVY_REASON}). Ouvrez un fichier dont le modèle compte moins de voxels isolés. La scène en cours n'a pas été modifiée.`,
  );
}

/**
 * Lets the user choose a `.voxstudio` file and opens its scene in place of the scene
 * being edited. Ready to be passed to `EditorShell` as the `open` file action.
 *
 * @returns A promise settled once the scene is open, the file refused, the replacement
 *   declined or the picker closed without a choice.
 * @throws Error (rejected promise) when the browser cannot read the chosen file; the
 *   shell reports it as an unexpected error.
 * @remarks The file is validated entirely before the scene being edited is replaced: on
 *   any error, a message says why and the current scene is left untouched. The same
 *   goes for a valid file whose scene is too heavy to be displayed (`isTooHeavyToOpen`):
 *   it is refused before anything is meshed, and neither the current scene nor its
 *   automatic save changes. When the current scene has changes not saved in a file, the
 *   user is asked to confirm its replacement and declining leaves it untouched, without
 *   a message. On success, replaces the session of the editing store (undo history
 *   included) and shows a message. Files bigger than `MAX_PROJECT_FILE_BYTES` are
 *   refused without being read.
 */
export const openProject: FileActionHandler = async () => {
  const file = await pickFile(PROJECT_FILE_EXTENSION);
  if (file === null) return;
  if (file.size > MAX_PROJECT_FILE_BYTES) {
    reportRefusedFile(file.name, 'FILE_TOO_LARGE');
    return;
  }
  const result = parseProject(await file.text());
  if (!result.ok) {
    console.warn(`Project file "${file.name}" refused.`, result.error);
    reportRefusedFile(file.name, result.error.code);
    return;
  }
  if (isTooHeavyToOpen(result.scene.grid)) {
    console.warn(`Project file "${file.name}" refused: its scene is too heavy.`);
    reportTooHeavyFile(file.name);
    return;
  }
  if (!confirmReplacingScene(file.name)) return;
  editingStore.getState().openScene(result.scene);
  toast.success(`« ${file.name} » ouvert.`);
};

/**
 * Downloads the scene being edited as `<scene name>.voxstudio`. Ready to be passed to
 * `EditorShell` as the `save` file action.
 *
 * @param context - Context of the file action; only its scene is read.
 * @remarks Starts a download, marks the scene as saved in a file and shows a message.
 *   The browser gives no way to know whether the user then cancelled the download.
 */
export const saveProject: FileActionHandler = ({ scene }) => {
  const fileName = sceneFileName(scene.name, PROJECT_FILE_EXTENSION);
  downloadFile(serializeProject(scene), fileName, PROJECT_MEDIA_TYPE);
  markSavedToFile();
  toast.success(`« ${fileName} » enregistré.`);
};
