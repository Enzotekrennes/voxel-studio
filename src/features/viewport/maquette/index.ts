/**
 * Public API of the maquette preview and of the PNG capture: the render mode store
 * (editing view or maquette preview, and whether the preview can run), the controller
 * that applies it to a viewport, the sentences that tell why the preview is unavailable,
 * and the "Capture PNG" file action. Other features import from here only.
 *
 * Kept apart from the public API of the viewport (`../index.ts`): the capture action
 * builds on the storage feature, which builds on the steps feature, which imports the
 * viewport API. Exported from there, it would close that loop.
 *
 * @module
 */
export {
  PNG_FILE_EXTENSION,
  capturePng,
  createCapturePngAction,
  type CapturePngContext,
  type PngCaptureSource,
} from './capture-png-action';
export { type CaptureScale } from './capture-size';
export {
  maquetteUnavailableMessage,
  maquetteUnavailableReasonText,
  maquetteUnavailableStatement,
  type MaquetteAvailability,
  type MaquetteUnavailableReason,
} from './maquette-support';
export { type PngCapture } from './png-capture';
export { CAPTURE_SCALES } from '../render-config';
export {
  attachRenderModeController,
  type RenderModeViewport,
} from './render-mode-controller';
export {
  createRenderModeStore,
  renderModeStore,
  useRenderModeStore,
  type RenderMode,
  type RenderModeState,
} from './render-mode-store';
