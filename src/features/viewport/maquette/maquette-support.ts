/**
 * Whether the maquette preview can run on the graphics context of the viewport, and how
 * to say it when it cannot. Exposes the `MaquetteAvailability` answer and its reasons,
 * the capability probe (`probeMaquetteSupport`, a pure function, and
 * `readMaquetteCapabilities`, which reads what it needs from the renderer) and the French
 * sentences shown to the user. Starting the preview itself, the first time it is asked
 * for, and catching what fails there or in a later frame, is done by `viewport-engine.ts`.
 */
import type { WebGLRenderer } from 'three';

/** Why the maquette preview cannot run. */
export type MaquetteUnavailableReason =
  /**
   * The graphics context cannot draw into high-precision (floating-point) images, which
   * hold the lighting of the preview before tone mapping and its ambient occlusion.
   */
  | 'float-render-target-unsupported'
  /** The passes of the preview could not be created, or their first image failed. */
  | 'initialization-failed'
  /** The preview started, then one of its later frames could not be drawn. */
  | 'drawing-failed';

/** Whether the maquette preview can run, with the reason when it cannot. */
export type MaquetteAvailability =
  | { readonly available: true }
  | { readonly available: false; readonly reason: MaquetteUnavailableReason };

/** What the probe needs to know about a graphics context. */
export interface MaquetteCapabilities {
  /**
   * Whether the context can draw into floating-point images of any precision (WebGL
   * extension `EXT_color_buffer_float`).
   */
  readonly colorBufferFloat: boolean;
  /**
   * Whether the context can draw into half-precision floating-point images (WebGL
   * extension `EXT_color_buffer_half_float`), the precision the preview uses.
   */
  readonly colorBufferHalfFloat: boolean;
}

/**
 * The answer of a context that can run the preview. It is also what a viewport answers
 * before the preview was ever asked for: nothing is probed until then.
 */
export const MAQUETTE_AVAILABLE: MaquetteAvailability = Object.freeze({
  available: true,
});

/**
 * Tells whether a graphics context has what the maquette preview needs. WebGL 2 itself
 * is not probed: the whole editor requires it. Of what the preview adds, only drawing
 * into half-float images is optional in WebGL 2; depth textures, multisampling and a
 * 2048-texel shadow map are guaranteed.
 *
 * @param capabilities - Capabilities of the context, from `readMaquetteCapabilities`.
 * @returns Available, or unavailable with `float-render-target-unsupported` when
 *   neither extension is present.
 */
export function probeMaquetteSupport(
  capabilities: MaquetteCapabilities,
): MaquetteAvailability {
  if (!capabilities.colorBufferFloat && !capabilities.colorBufferHalfFloat) {
    return { available: false, reason: 'float-render-target-unsupported' };
  }
  return MAQUETTE_AVAILABLE;
}

/**
 * Reads from a renderer the capabilities the probe looks at.
 *
 * @param renderer - Renderer of the viewport.
 * @returns The capabilities of its graphics context.
 * @remarks Asks the context for the two extensions, which turns them on when present.
 */
export function readMaquetteCapabilities(renderer: WebGLRenderer): MaquetteCapabilities {
  return {
    colorBufferFloat: renderer.extensions.has('EXT_color_buffer_float'),
    colorBufferHalfFloat: renderer.extensions.has('EXT_color_buffer_half_float'),
  };
}

/** What is wrong, in French, for each reason; completes « Indisponible : … ». */
const REASON_TEXTS: Readonly<Record<MaquetteUnavailableReason, string>> = {
  'float-render-target-unsupported':
    'cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision',
  'initialization-failed':
    "l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur",
  'drawing-failed':
    "l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur",
};

/**
 * Words why the maquette preview is unavailable, for the tooltip of its disabled switch.
 *
 * @param reason - Why the preview cannot run.
 * @returns A short phrase in French, without a final period.
 */
export function maquetteUnavailableReasonText(reason: MaquetteUnavailableReason): string {
  return `Indisponible : ${REASON_TEXTS[reason]}`;
}

/**
 * Words that the maquette preview is unavailable and why, to be completed by what it
 * means where it is shown (an alert, the message of a capture).
 *
 * @param reason - Why the preview cannot run.
 * @returns A sentence in French, without a final period.
 */
export function maquetteUnavailableStatement(reason: MaquetteUnavailableReason): string {
  return `Aperçu maquette indisponible : ${REASON_TEXTS[reason]}`;
}

/**
 * Words the message shown when the maquette preview turns out to be unavailable.
 *
 * @param reason - Why the preview cannot run.
 * @returns Sentences in French: what is unavailable, why, and what still works.
 */
export function maquetteUnavailableMessage(reason: MaquetteUnavailableReason): string {
  return `${maquetteUnavailableStatement(reason)}. Le mode édition reste utilisable.`;
}
