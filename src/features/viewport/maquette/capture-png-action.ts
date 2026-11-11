/**
 * File action "Capture PNG": captures the viewport as a PNG image, rendered as the
 * maquette preview, starts its download under the name of the scene and tells the user.
 * Exposes `capturePng`, the handler to pass to the editor shell as
 * `FileActions['capturePng']`, `createCapturePngAction` to capture at another scale, and
 * the extension of the file. The image itself is drawn by the `ViewportEngine`.
 */
import { toast } from '../../../components/ui';
import type { Scene } from '../../scene';
import { downloadFile, sceneFileName } from '../../storage';

import type { CaptureScale } from './capture-size';
import {
  maquetteUnavailableStatement,
  type MaquetteAvailability,
} from './maquette-support';
import type { PngCapture } from './png-capture';
import { renderModeStore, type RenderModeState } from './render-mode-store';

/** Extension of a PNG file, with its dot. */
export const PNG_FILE_EXTENSION = '.png';

/** Media type of a PNG file. */
const PNG_MEDIA_TYPE = 'image/png';

/** What the capture needs from the viewport; `ViewportEngine` provides it. */
export interface PngCaptureSource {
  /** Whether the maquette preview can run on the viewport, with the reason when not. */
  readonly maquetteAvailability: MaquetteAvailability;
  /**
   * Captures the scene as a PNG image; see `ViewportEngine.capturePng`.
   *
   * @param scale - Size of the image relative to the pixels of the viewport.
   * @returns The PNG file with its size and how it was rendered.
   */
  capturePng(scale?: CaptureScale): Promise<PngCapture>;
}

/**
 * What the capture action receives when it runs. The context of the file actions of the
 * editor shell (`FileActionContext`) fits it.
 */
export interface CapturePngContext {
  /** Scene being edited; its name becomes the name of the file. */
  readonly scene: Scene;
  /** Engine of the viewport; `null` while the viewport is not ready. */
  readonly engine: PngCaptureSource | null;
}

/**
 * Creates the "Capture PNG" file action for a scale.
 *
 * The action downloads a PNG image named after the scene: the model on its table as the
 * maquette preview draws it, whatever the mode shown, from the current camera and at the
 * step shown, without grid, axes, cursor, mirror planes nor interface. The mode shown
 * and the camera are left as they were.
 *
 * @param scale - Size of the image relative to the pixels of the viewport: 1 (the
 *   default) or 2.
 * @param store - Render mode store told when the capture finds out that the maquette
 *   preview cannot run; the application store by default.
 * @returns The handler, to pass to `EditorShell` as the `capturePng` file action. It
 *   rejects when the capture fails; the shell reports it as an unexpected error.
 * @remarks The handler downloads the file and shows a success message with its name and
 *   its size in pixels. When the maquette preview cannot run on the graphics card, the
 *   image is the editing view, without grid nor cursor, and a warning says so instead;
 *   the render mode store then records that the preview is unavailable. Without a
 *   viewport, nothing is downloaded and an error message says so.
 */
export function createCapturePngAction(
  scale: CaptureScale = 1,
  store: { getState(): RenderModeState } = renderModeStore,
): (context: CapturePngContext) => Promise<void> {
  return async ({ scene, engine }) => {
    if (engine === null) {
      toast.error(
        "Capture impossible : la vue 3D n'est pas prête. Réessayez ; si le problème persiste, rechargez la page.",
      );
      return;
    }
    const capture = await engine.capturePng(scale);
    const fileName = sceneFileName(scene.name, PNG_FILE_EXTENSION);
    downloadFile(await capture.blob.arrayBuffer(), fileName, PNG_MEDIA_TYPE);

    const size = `${String(capture.width)} × ${String(capture.height)} px`;
    const availability = engine.maquetteAvailability;
    if (capture.rendering === 'maquette' || availability.available) {
      toast.success(`« ${fileName} » capturé · ${size}`);
      return;
    }
    store.getState().reportUnavailable(availability.reason);
    toast.warning(
      `« ${fileName} » capturé en rendu d'édition · ${size}. ${maquetteUnavailableStatement(availability.reason)}.`,
      { persistent: true },
    );
  };
}

/**
 * Captures the viewport as a PNG image of its own size in pixels. Ready to be passed to
 * `EditorShell` as the `capturePng` file action; see {@link createCapturePngAction}.
 */
export const capturePng = createCapturePngAction();
