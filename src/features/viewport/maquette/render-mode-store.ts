/**
 * Render mode of the viewport, shared by the interface and the engine: the editing view
 * or the maquette preview, and whether the preview can run at all.
 * Exposes the application store (`renderModeStore`), its React hook
 * (`useRenderModeStore`) and `createRenderModeStore` for isolated instances in tests.
 * The store holds no renderer: `render-mode-controller.ts` applies the mode to the
 * engine and reports back when the preview cannot start. The mode is kept when another
 * scene is opened.
 */
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

import type { MaquetteAvailability, MaquetteUnavailableReason } from './maquette-support';

/**
 * How the viewport draws the scene. `edit`: the fast editing view, with grid and axes.
 * `maquette`: the preview of the model on its table, with soft shadows, ambient
 * occlusion and beveled voxels. Editing works in both.
 */
export type RenderMode = 'edit' | 'maquette';

/** State and actions of the render mode store. */
export interface RenderModeState {
  /** Mode the viewport shows. */
  readonly mode: RenderMode;
  /**
   * Whether the maquette preview can run, with the reason when it cannot. Available
   * until a viewport finds out otherwise; once unavailable it stays so for the session,
   * and `mode` stays `edit`.
   */
  readonly availability: MaquetteAvailability;

  /**
   * Asks the viewport to show a mode.
   *
   * @param mode - Mode to show.
   * @returns `true` when the mode is now the requested one; `false` when the maquette
   *   preview was asked for while unavailable (nothing changes).
   */
  setMode(mode: RenderMode): boolean;

  /**
   * Records that the maquette preview cannot run. Called by the render mode controller.
   *
   * @param reason - Why the preview cannot run.
   * @remarks Sets `mode` back to `edit`. The first reason reported is kept.
   */
  reportUnavailable(reason: MaquetteUnavailableReason): void;
}

/**
 * Creates an independent render mode store, in the editing mode, with the preview
 * available. The application uses the shared {@link renderModeStore}; tests create
 * their own.
 *
 * @returns The store.
 */
export function createRenderModeStore(): StoreApi<RenderModeState> {
  return createStore<RenderModeState>()((set, get) => ({
    mode: 'edit',
    availability: { available: true },

    setMode(mode) {
      if (mode === 'maquette' && !get().availability.available) return false;
      if (get().mode !== mode) set({ mode });
      return true;
    },

    reportUnavailable(reason) {
      if (!get().availability.available) return;
      set({ mode: 'edit', availability: { available: false, reason } });
    },
  }));
}

/** Render mode store of the application. Non-React code reads and subscribes to it directly. */
export const renderModeStore = createRenderModeStore();

/**
 * Reads a part of the application render mode store from a React component, and renders
 * the component again when that part changes.
 *
 * @param selector - Picks the value the component needs, for example
 *   `(state) => state.mode`. Return a stored value or a primitive, not a new object, so
 *   the component only renders when it changes.
 * @returns The selected value.
 */
export function useRenderModeStore<T>(selector: (state: RenderModeState) => T): T {
  return useStore(renderModeStore, selector);
}
