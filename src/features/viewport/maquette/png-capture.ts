/**
 * What a PNG capture of the viewport is made of, and the step that turns the content of
 * its canvas into a PNG file. Exposes the `PngCapture` result and `snapshotCanvasAsPng`.
 * Drawing the image to capture is done by `viewport-engine.ts`; naming and downloading
 * the file by `capture-png-action.ts`.
 */
import type { RenderMode } from './render-mode-store';

/** A captured image of the viewport. */
export interface PngCapture {
  /** Content of the PNG file. */
  readonly blob: Blob;
  /** Width of the image, in pixels. */
  readonly width: number;
  /** Height of the image, in pixels. */
  readonly height: number;
  /**
   * How the image was rendered: `maquette`, or `edit` when the maquette preview cannot
   * run on this graphics card (the editing view, without guides nor overlays).
   */
  readonly rendering: RenderMode;
}

/**
 * Encodes what a canvas shows as a PNG file.
 *
 * The image is taken when the function is called: drawing into the canvas or resizing it
 * afterwards does not change the file. A WebGL canvas only keeps its image until the
 * browser shows it, so call this in the task that drew the frame, right after it.
 *
 * @param canvas - Canvas to capture.
 * @returns A promise of the PNG file, of the size of the drawing buffer of the canvas.
 * @throws Error (rejected promise) when the browser cannot encode the image, which
 *   happens when the canvas has no pixel or is larger than the browser accepts.
 */
export function snapshotCanvasAsPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(
          new Error(
            `The browser could not encode the ${String(canvas.width)} × ${String(canvas.height)} canvas as a PNG image.`,
          ),
        );
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
