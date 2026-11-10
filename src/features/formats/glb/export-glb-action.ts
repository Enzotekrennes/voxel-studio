/**
 * File action "export to .glb with steps": generates the file of the scene, starts its
 * download and tells the user. Exposes `exportGlb`, the handler to pass to the editor
 * shell as `FileActions['exportGlb']`, and `downloadGlb`. The content of the file is
 * built by `glb-builder.ts`.
 */
import { toast } from '../../../components/ui';
import type { FileActionHandler } from '../../shell';

import { generateGlb } from './glb-builder';

/** Name of the downloaded file when the scene has no name. */
export const DEFAULT_GLB_FILE_NAME = 'scene.glb';

/** Media type of a binary glTF file. */
const GLB_MEDIA_TYPE = 'model/gltf-binary';

/**
 * Starts the download of a `.glb` file by the browser.
 *
 * @param data - Content of the file, as returned by `generateGlb`.
 * @param fileName - Name proposed for the file, extension included; `scene.glb` by
 *   default.
 * @remarks Clicks a temporary link to an object URL, which is revoked right after: the
 *   browser has already taken the content of the file at that point.
 */
export function downloadGlb(
  data: ArrayBuffer,
  fileName: string = DEFAULT_GLB_FILE_NAME,
): void {
  const url = URL.createObjectURL(new Blob([data], { type: GLB_MEDIA_TYPE }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports the scene being edited to `scene.glb`, with one mesh per build step.
 * Ready to be passed to `EditorShell` as the `exportGlb` file action.
 *
 * @param context - Context of the file action; only its scene is read.
 * @returns A promise settled once the download has started or been refused.
 * @throws Error (rejected promise) when the generation of the file fails; the shell
 *   reports it as an unexpected error.
 * @remarks Downloads the file and shows a success message with the number of steps
 *   written. On an empty scene, no file is produced and a message says so.
 */
export const exportGlb: FileActionHandler = async ({ scene }) => {
  const result = await generateGlb(scene);
  if (!result.ok) {
    toast.info('La scène est vide : rien à exporter.');
    return;
  }
  downloadGlb(result.data, DEFAULT_GLB_FILE_NAME);
  const steps = result.exportedStepCount === 1 ? 'étape' : 'étapes';
  toast.success(
    `${DEFAULT_GLB_FILE_NAME} exporté · ${String(result.exportedStepCount)} ${steps}`,
  );
};
