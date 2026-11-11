/**
 * File action "export to .glb with steps": generates the file of the scene, starts its
 * download under the name of the scene and tells the user. Exposes `exportGlb`, the
 * handler to pass to the editor shell as `FileActions['exportGlb']`, and the extension
 * of the file. The content of the file is built by `glb-builder.ts`.
 */
import { toast } from '../../../components/ui';
import type { FileActionHandler } from '../../shell';
import { downloadFile, sceneFileName } from '../../storage';

import { generateGlb } from './glb-builder';

/** Extension of a binary glTF file, with its dot. */
export const GLB_FILE_EXTENSION = '.glb';

/** Media type of a binary glTF file. */
const GLB_MEDIA_TYPE = 'model/gltf-binary';

/**
 * Exports the scene being edited to a `.glb` file named after the scene, with one mesh
 * per build step. Ready to be passed to `EditorShell` as the `exportGlb` file action.
 *
 * @param context - Context of the file action; only its scene is read.
 * @returns A promise settled once the download has started or been refused.
 * @throws Error (rejected promise) when the generation of the file fails; the shell
 *   reports it as an unexpected error.
 * @remarks Downloads the file and shows a success message with its name and the number
 *   of steps written. On an empty scene, no file is produced and a message says so.
 */
export const exportGlb: FileActionHandler = async ({ scene }) => {
  const result = await generateGlb(scene);
  if (!result.ok) {
    toast.info('La scène est vide : rien à exporter.');
    return;
  }
  const fileName = sceneFileName(scene.name, GLB_FILE_EXTENSION);
  downloadFile(result.data, fileName, GLB_MEDIA_TYPE);
  const steps = result.exportedStepCount === 1 ? 'étape' : 'étapes';
  toast.success(`${fileName} exporté · ${String(result.exportedStepCount)} ${steps}`);
};
