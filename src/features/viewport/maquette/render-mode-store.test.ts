/**
 * Unit tests of the render mode store: the mode at start, switching between the editing
 * view and the maquette preview, and what happens once the preview is reported
 * unavailable.
 */
import { expect, test, vi } from 'vitest';

import { createRenderModeStore, renderModeStore } from './render-mode-store';

test('starts in the editing view, with the maquette preview available', () => {
  const store = createRenderModeStore();

  expect(store.getState().mode).toBe('edit');
  expect(store.getState().availability).toEqual({ available: true });
  expect(renderModeStore.getState().mode).toBe('edit');
});

test('switches to the maquette preview and back', () => {
  const store = createRenderModeStore();

  expect(store.getState().setMode('maquette')).toBe(true);
  expect(store.getState().mode).toBe('maquette');

  expect(store.getState().setMode('edit')).toBe(true);
  expect(store.getState().mode).toBe('edit');
});

test('asking for the mode already shown notifies nobody', () => {
  const store = createRenderModeStore();
  const listener = vi.fn();
  store.subscribe(listener);

  expect(store.getState().setMode('edit')).toBe(true);

  expect(listener).not.toHaveBeenCalled();
});

test('a preview reported unavailable goes back to the editing view and keeps its reason', () => {
  const store = createRenderModeStore();
  store.getState().setMode('maquette');

  store.getState().reportUnavailable('initialization-failed');

  expect(store.getState().mode).toBe('edit');
  expect(store.getState().availability).toEqual({
    available: false,
    reason: 'initialization-failed',
  });
});

test('an unavailable preview cannot be asked for again, the editing view still can', () => {
  const store = createRenderModeStore();
  store.getState().reportUnavailable('float-render-target-unsupported');

  expect(store.getState().setMode('maquette')).toBe(false);
  expect(store.getState().mode).toBe('edit');
  expect(store.getState().setMode('edit')).toBe(true);
});

test('the first reason reported is kept', () => {
  const store = createRenderModeStore();
  store.getState().reportUnavailable('float-render-target-unsupported');
  const listener = vi.fn();
  store.subscribe(listener);

  store.getState().reportUnavailable('initialization-failed');

  expect(store.getState().availability).toEqual({
    available: false,
    reason: 'float-render-target-unsupported',
  });
  expect(listener).not.toHaveBeenCalled();
});

test('two stores do not share their state', () => {
  const first = createRenderModeStore();
  const second = createRenderModeStore();

  first.getState().setMode('maquette');

  expect(second.getState().mode).toBe('edit');
});
