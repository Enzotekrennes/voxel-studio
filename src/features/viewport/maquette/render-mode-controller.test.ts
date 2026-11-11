/**
 * Tests of the render mode controller against a stand-in viewport: the mode of the store
 * reaches the viewport at once and after each change, and a viewport that cannot show
 * the maquette preview, or that loses it on a later frame, makes the store fall back to
 * the editing view, with one notification.
 */
import { describe, expect, test, vi } from 'vitest';

import type { MaquetteAvailability, MaquetteUnavailableReason } from './maquette-support';
import {
  attachRenderModeController,
  type RenderModeViewport,
} from './render-mode-controller';
import { createRenderModeStore, type RenderMode } from './render-mode-store';

/** A stand-in viewport that records the modes it is asked to show. */
interface StandInViewport extends RenderModeViewport {
  /** Modes asked for, oldest first. */
  readonly requests: RenderMode[];
  /**
   * Makes the viewport lose the preview it shows, as a frame that cannot be drawn does:
   * the preview becomes unavailable and the listeners are called.
   */
  losePreview(reason: MaquetteUnavailableReason): void;
}

/**
 * Creates a stand-in viewport.
 *
 * @param failure - Reason for which the viewport cannot show the maquette preview;
 *   omitted for a viewport that can.
 * @returns The viewport. As the engine does, it only finds out that the preview cannot
 *   run when the preview is asked for.
 */
function createViewport(failure?: MaquetteUnavailableReason): StandInViewport {
  const requests: RenderMode[] = [];
  const listeners = new Set<() => void>();
  let availability: MaquetteAvailability = { available: true };
  return {
    requests,
    losePreview(reason) {
      availability = { available: false, reason };
      for (const listener of listeners) listener();
    },
    onMaquetteLost(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get maquetteAvailability() {
      return availability;
    },
    setRenderMode(mode) {
      requests.push(mode);
      if (mode === 'maquette' && failure !== undefined) {
        availability = { available: false, reason: failure };
        return 'edit';
      }
      return mode;
    },
  };
}

describe('a viewport that can show the maquette preview', () => {
  test('is shown in the mode of the store at once', () => {
    const store = createRenderModeStore();
    store.getState().setMode('maquette');
    const viewport = createViewport();

    attachRenderModeController(viewport, undefined, store);

    expect(viewport.requests).toEqual(['maquette']);
  });

  test('follows each change of mode', () => {
    const store = createRenderModeStore();
    const viewport = createViewport();
    const onUnavailable = vi.fn();
    attachRenderModeController(viewport, onUnavailable, store);

    store.getState().setMode('maquette');
    store.getState().setMode('edit');

    expect(viewport.requests).toEqual(['edit', 'maquette', 'edit']);
    expect(store.getState().availability).toEqual({ available: true });
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  test('is left alone once the controller is detached', () => {
    const store = createRenderModeStore();
    const viewport = createViewport();
    const detach = attachRenderModeController(viewport, undefined, store);

    detach();
    store.getState().setMode('maquette');

    expect(viewport.requests).toEqual(['edit']);
  });
});

describe('a viewport that loses the maquette preview while it shows it', () => {
  test('sends the store back to the editing view, with the reason and one notification', () => {
    const store = createRenderModeStore();
    const viewport = createViewport();
    const onUnavailable = vi.fn();
    attachRenderModeController(viewport, onUnavailable, store);
    store.getState().setMode('maquette');

    viewport.losePreview('drawing-failed');

    expect(store.getState().mode).toBe('edit');
    expect(store.getState().availability).toEqual({
      available: false,
      reason: 'drawing-failed',
    });
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith('drawing-failed');
    expect(store.getState().setMode('maquette')).toBe(false);
    expect(viewport.requests).toEqual(['edit', 'maquette', 'edit']);
  });

  test('is no longer listened to once the controller is detached', () => {
    const store = createRenderModeStore();
    const viewport = createViewport();
    const onUnavailable = vi.fn();
    const detach = attachRenderModeController(viewport, onUnavailable, store);
    store.getState().setMode('maquette');
    detach();

    viewport.losePreview('drawing-failed');

    expect(store.getState().mode).toBe('maquette');
    expect(store.getState().availability).toEqual({ available: true });
    expect(onUnavailable).not.toHaveBeenCalled();
  });
});

describe('a viewport that cannot show the maquette preview', () => {
  test('stays in the editing view, and the store learns why, when the preview is asked for', () => {
    const store = createRenderModeStore();
    const viewport = createViewport('initialization-failed');
    const onUnavailable = vi.fn();
    attachRenderModeController(viewport, onUnavailable, store);
    expect(store.getState().availability).toEqual({ available: true });

    store.getState().setMode('maquette');

    expect(store.getState().mode).toBe('edit');
    expect(store.getState().availability).toEqual({
      available: false,
      reason: 'initialization-failed',
    });
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith('initialization-failed');
    // The preview was tried once, then the editing view asked for again.
    expect(viewport.requests).toEqual(['edit', 'maquette', 'edit']);
  });

  test('is found out at once when the store already asks for the preview', () => {
    const store = createRenderModeStore();
    store.getState().setMode('maquette');
    const onUnavailable = vi.fn();

    attachRenderModeController(
      createViewport('float-render-target-unsupported'),
      onUnavailable,
      store,
    );

    expect(store.getState().mode).toBe('edit');
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith(
      'float-render-target-unsupported',
    );
  });

  test('is told to the user once, also when another viewport takes over', () => {
    const store = createRenderModeStore();
    const onUnavailable = vi.fn();
    const detach = attachRenderModeController(
      createViewport('initialization-failed'),
      onUnavailable,
      store,
    );
    store.getState().setMode('maquette');
    detach();

    // The viewport of the next scene: the store refuses the preview before it is asked.
    const next = createViewport('initialization-failed');
    attachRenderModeController(next, onUnavailable, store);
    store.getState().setMode('maquette');

    expect(next.requests).toEqual(['edit']);
    expect(onUnavailable).toHaveBeenCalledOnce();
  });
});
