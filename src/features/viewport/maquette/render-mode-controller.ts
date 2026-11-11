/**
 * Link between the render mode store and the viewport that draws: applies the mode of
 * the store to the engine, at once and after each change, and records in the store that
 * the maquette preview is unavailable when the engine turns out unable to show it.
 * Exposes `attachRenderModeController` and the `RenderModeViewport` it drives. Starting
 * the preview and finding out whether it can run is the work of the engine.
 */
import type { StoreApi } from 'zustand/vanilla';

import type { MaquetteAvailability, MaquetteUnavailableReason } from './maquette-support';
import {
  renderModeStore,
  type RenderMode,
  type RenderModeState,
} from './render-mode-store';

/** What the controller needs from the viewport; `ViewportEngine` provides it. */
export interface RenderModeViewport {
  /**
   * Whether the maquette preview can run on this viewport, with the reason when not.
   * Read after `setRenderMode` showed another mode than the one asked for.
   */
  readonly maquetteAvailability: MaquetteAvailability;
  /**
   * Shows the scene in a render mode.
   *
   * @param mode - Mode to show.
   * @returns The mode shown after the call: `edit` when the maquette preview was asked
   *   for and cannot start.
   */
  setRenderMode(mode: RenderMode): RenderMode;
}

/**
 * Makes a viewport show the mode of the render mode store.
 *
 * - The mode of the store is applied at once, so a new viewport (another scene) opens in
 *   the mode the user chose, then after each change of the store.
 * - When the viewport cannot show the maquette preview it was asked for, because its
 *   graphics context lacks a capability or because starting the preview failed, the
 *   store is told: its mode goes back to `edit` and its availability carries the reason.
 *
 * @param viewport - Viewport to drive, usually the `ViewportEngine`.
 * @param onUnavailable - Called with the reason when the preview turns out to be
 *   unavailable, so that the interface can tell the user. Not called for a store that
 *   already knows: once per session with the application store.
 * @param store - Render mode store to follow; the application store by default.
 * @returns A function that detaches the controller. The viewport keeps the mode it
 *   shows.
 */
export function attachRenderModeController(
  viewport: RenderModeViewport,
  onUnavailable?: (reason: MaquetteUnavailableReason) => void,
  store: StoreApi<RenderModeState> = renderModeStore,
): () => void {
  /** Shows the mode of the store, or learns that the viewport cannot. */
  const applyMode = (): void => {
    const { mode } = store.getState();
    if (viewport.setRenderMode(mode) === mode) return;
    const availability = viewport.maquetteAvailability;
    if (availability.available) return;
    const alreadyKnown = !store.getState().availability.available;
    store.getState().reportUnavailable(availability.reason);
    if (!alreadyKnown) onUnavailable?.(availability.reason);
  };

  applyMode();
  return store.subscribe((state, previous) => {
    if (state.mode !== previous.mode) applyMode();
  });
}
