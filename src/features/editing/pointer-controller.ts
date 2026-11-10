/**
 * Link between the mouse, the editing tools and the viewport: the left button drives the
 * active tool on the voxel under the pointer, a drag groups its voxels into one command,
 * the hover cursor previews the next click, Alt + click picks a color, and the viewport is
 * refreshed after every change of the grid, undo and redo included. Nothing is edited
 * and no cursor is shown while the store has an editing lock.
 * Exposes `attachEditingController` and the `EditingViewport` it drives. Tool rules live
 * in `tools.ts`, picking in `ray.ts`, keyboard shortcuts in `shortcuts.ts`.
 */
import type { StoreApi } from 'zustand/vanilla';

import type { Scene } from '../scene';
import type { CursorAppearance, PointerRay } from '../viewport';

import { editingStore, type EditingSession, type EditingState } from './editing-store';
import { castRay, type RayHit, type RayTarget } from './ray';
import { ToolStroke, resolvePickedColor, resolveToolCursor } from './tools';

/** Button index of the left mouse button in pointer events. */
const LEFT_BUTTON = 0;

/** What the controller needs from the viewport; `ViewportEngine` provides it. */
export interface EditingViewport {
  /** Scene the viewport draws. Tools only act while it is the scene of the session. */
  readonly scene: Scene;
  /** Element that receives the pointer events of the 3D view. */
  readonly canvas: HTMLElement;
  /**
   * Computes the picking ray of a pointer position.
   *
   * @param clientX - Pointer position from the left of the window, in CSS pixels.
   * @param clientY - Pointer position from the top of the window, in CSS pixels.
   * @returns The ray in scene units, or `null` when it cannot be computed.
   */
  pointerRay(clientX: number, clientY: number): PointerRay | null;
  /**
   * Shows the hover cursor, or hides it.
   *
   * @param appearance - Cell and look of the cursor; `null` hides it.
   */
  setCursor(appearance: CursorAppearance | null): void;
  /** Redraws the chunks of the grid modified since the last call. */
  syncChunks(): void;
  /**
   * Registers a function called each time the camera moves (orbit, zoom, pan, from the
   * mouse or the keyboard).
   *
   * @param listener - Function to call after each camera move.
   * @returns A function that removes the listener.
   */
  onCameraChange(listener: () => void): () => void;
}

/** A tool gesture in progress and the pointer that makes it. */
interface ActiveStroke {
  readonly stroke: ToolStroke;
  readonly pointerId: number;
}

/**
 * Makes the left mouse button edit the scene shown by a viewport.
 *
 * - Press: starts a gesture with the active tool and color of the store, and applies it
 *   to the cell under the pointer. Move while pressed: applies it to each new cell.
 *   Release: records the whole gesture as one command through the store.
 * - Alt + press: color picker. The color of the voxel under the pointer becomes the
 *   active color; the grid is not modified and no gesture starts.
 * - Move without pressing: shows the hover cursor of the active tool. The cursor is
 *   computed again when the camera moves under a still pointer.
 * - Any change of the store revision (command, undo, redo) redraws the modified chunks.
 *
 * Nothing happens while the store has no session or its scene is not the one the
 * viewport draws. While the store has an editing lock, a press edits nothing, picks no
 * color (hidden voxels of later steps could be picked) and is reported through
 * `notifyEditRefused`, and no hover cursor is shown. The other mouse buttons are left to
 * the camera.
 *
 * @param viewport - Viewport to drive, usually the `ViewportEngine`.
 * @param store - Editing store to read and to record commands in; the application store
 *   by default.
 * @returns A function that detaches the controller: listeners removed, cursor hidden. A
 *   gesture in progress is recorded first.
 */
export function attachEditingController(
  viewport: EditingViewport,
  store: StoreApi<EditingState> = editingStore,
): () => void {
  const { canvas } = viewport;
  let active: ActiveStroke | null = null;
  let lastPointer: { readonly clientX: number; readonly clientY: number } | null = null;
  let shownCursor = '';

  /** Session of the store when it edits the scene of this viewport, `null` otherwise. */
  const currentSession = (): EditingSession | null => {
    const { session } = store.getState();
    return session !== null && session.scene === viewport.scene ? session : null;
  };

  /** Casts the picking ray of a pointer position against a grid or a stroke. */
  const pick = (target: RayTarget, clientX: number, clientY: number): RayHit | null => {
    const ray = viewport.pointerRay(clientX, clientY);
    return ray === null ? null : castRay(target, ray.origin, ray.direction);
  };

  /** Computes the hover cursor for the last known pointer position. */
  const cursorUnderPointer = (): CursorAppearance | null => {
    const session = currentSession();
    // During a gesture the edited cells themselves show what the tool does.
    if (session === null || lastPointer === null || active !== null) return null;
    const { scene } = session;
    const { activeTool, activeColor, editLock } = store.getState();
    // A preview would promise an edit that the lock refuses.
    if (editLock !== null) return null;
    const hit = pick(scene.grid, lastPointer.clientX, lastPointer.clientY);
    const cursor = resolveToolCursor(scene, activeTool, activeColor, hit);
    if (cursor === null) return null;
    return {
      cell: cursor.cell,
      fill: cursor.fillColor === null ? null : scene.palette.getColor(cursor.fillColor),
      outline: cursor.outline,
    };
  };

  /** Updates the hover cursor, touching the viewport only when what it shows changes. */
  const refreshCursor = (): void => {
    const cursor = cursorUnderPointer();
    const signature = cursor === null ? '' : JSON.stringify(cursor);
    if (signature === shownCursor) return;
    shownCursor = signature;
    viewport.setCursor(cursor);
  };

  /** Applies the gesture in progress to the cell under a pointer position. */
  const applyStroke = (stroke: ToolStroke, event: PointerEvent): void => {
    // Picking against the stroke, not the grid: see `ToolStroke`.
    if (stroke.apply(pick(stroke, event.clientX, event.clientY))) viewport.syncChunks();
  };

  /** Ends the gesture in progress and records it as one command. */
  const finishStroke = (): void => {
    if (active === null) return;
    const command = active.stroke.finish();
    active = null;
    store.getState().setStrokeActive(false);
    store.getState().execute(command);
    refreshCursor();
  };

  /** Makes the color of the voxel under a pointer position the active color. */
  const pickColor = (scene: Scene, event: PointerEvent): void => {
    const hit = pick(scene.grid, event.clientX, event.clientY);
    const color = resolvePickedColor(scene, hit);
    if (color !== null) store.getState().setActiveColor(color);
  };

  const onPointerDown = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (event.button !== LEFT_BUTTON || active !== null) return;
    const session = currentSession();
    if (session === null) return;
    const { activeTool, activeColor, editLock } = store.getState();
    if (editLock !== null) {
      store.getState().notifyEditRefused();
      return;
    }
    if (event.altKey) {
      pickColor(session.scene, event);
      return;
    }
    const stroke = new ToolStroke(session.scene, activeTool, activeColor);
    active = { stroke, pointerId: event.pointerId };
    store.getState().setStrokeActive(true);
    // Keeps the gesture alive, and ends it properly, when the pointer leaves the canvas.
    canvas.setPointerCapture(event.pointerId);
    applyStroke(stroke, event);
    refreshCursor();
  };

  const onPointerMove = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (active?.pointerId === event.pointerId) applyStroke(active.stroke, event);
    refreshCursor();
  };

  const onPointerEnd = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    // Releasing another button (camera) during a gesture must not end it.
    if (active?.pointerId !== event.pointerId) return;
    if (event.type === 'pointerup' && event.button !== LEFT_BUTTON) return;
    finishStroke();
  };

  const onPointerLeave = (): void => {
    lastPointer = null;
    refreshCursor();
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.revision !== previous.revision) viewport.syncChunks();
    // A new tool, color, scene, lock or grid content changes what the next click would do.
    refreshCursor();
  });
  // The cell under a still pointer changes when the camera moves.
  const stopCameraListener = viewport.onCameraChange(refreshCursor);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('pointerleave', onPointerLeave);

  return () => {
    finishStroke();
    unsubscribe();
    stopCameraListener();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerEnd);
    canvas.removeEventListener('pointercancel', onPointerEnd);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    lastPointer = null;
    shownCursor = '';
    viewport.setCursor(null);
  };
}
