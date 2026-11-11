/**
 * Link between the mouse, the editing tools and the viewport: the left button drives the
 * active tool on the voxel under the pointer, a drag groups its voxels into one command
 * (or, with the Box tool, spans a block created at the release, unless Escape cancels
 * it), the hover cursor
 * previews the next click with its mirror images, Alt + click picks a color, and the
 * viewport is refreshed after every change of the grid, undo and redo included. Nothing
 * is edited and no cursor is shown while the store has an editing lock, and a gesture
 * never reaches a scene opened after it started.
 * Exposes `attachEditingController` and the `EditingViewport` it drives. Tool rules live
 * in `tools.ts`, `box.ts` and `fill.ts`, mirroring in `symmetry.ts`, picking in `ray.ts`,
 * keyboard shortcuts in `shortcuts.ts`.
 */
import type { StoreApi } from 'zustand/vanilla';

import { createCommand, type Scene, type Vec3 } from '../scene';
import type { CursorAppearance, PointerRay, SymmetryPlaneAxes } from '../viewport';

import { planBox, resolveBoxCorner, resolveBoxEdits, type BoxPlan } from './box';
import { editingStore, type EditingSession, type EditingState } from './editing-store';
import { resolveFillEdits } from './fill';
import { castRay, type RayHit, type RayTarget } from './ray';
import { NO_SYMMETRY, type SymmetryAxes } from './symmetry';
import {
  ToolStroke,
  resolvePickedColor,
  resolveToolCursor,
  resolveToolEdit,
} from './tools';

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
   * @param appearance - Cells and look of the cursor; `null` hides it.
   */
  setCursor(appearance: CursorAppearance | null): void;
  /**
   * Shows the mirror planes of the given axes and hides the others. Optional: a viewport
   * that cannot draw them leaves it out, and symmetry still applies to the edits.
   *
   * @param axes - Axes whose mirror plane is visible.
   */
  setSymmetryPlanes?(axes: SymmetryPlaneAxes): void;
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

/** A gesture of the Add, Remove or Paint tool in progress. */
interface ActiveStroke {
  readonly kind: 'stroke';
  readonly stroke: ToolStroke;
  /** Pointer that makes the gesture. */
  readonly pointerId: number;
  /** Scene the gesture started on, the one its command belongs to. */
  readonly scene: Scene;
}

/** A drag of the Box tool in progress: nothing is written before the release. */
interface ActiveBox {
  readonly kind: 'box';
  /** Pointer that makes the gesture. */
  readonly pointerId: number;
  /** Scene the gesture started on. */
  readonly scene: Scene;
  /** Color and symmetry of the store when the gesture started, fixed until its end. */
  readonly activeColor: number;
  readonly symmetry: SymmetryAxes;
  /** Corner designated at the press. */
  readonly start: Vec3;
  /** Corner designated by the last pointer position that reached something. */
  end: Vec3;
}

/**
 * Makes the left mouse button edit the scene shown by a viewport.
 *
 * - Add, Remove, Paint. Press: starts a gesture with the active tool, color and symmetry
 *   of the store, and applies it to the cell under the pointer and to its mirror images.
 *   Move while pressed: applies it to each new cell. Release: records the whole gesture
 *   as one command through the store.
 * - Box. Press: the cell the Add tool would fill becomes the first corner; nothing starts
 *   when there is none. Move while pressed: the cell under the pointer becomes the
 *   opposite corner (see `resolveBoxCorner`; the last one is kept while the pointer
 *   reaches nothing) and the block is previewed, in the viewport and in `boxPreview` of
 *   the store. Release: the block and its mirror images are created as one command (see
 *   `resolveBoxEdits`); a block of more cells than `MAX_BOX_VOXELS` creates nothing and
 *   is reported once through `notifyBoxRefused`, so that the interface can say why.
 *   Escape, a cancelled pointer, or detaching drops the box without a report: nothing
 *   was written yet, and the rest of the drag does nothing until the button is released.
 * - Fill. Press: recolors the region of the pointed voxel as one command (see
 *   `resolveFillEdits`); there is no drag.
 * - Alt + press: color picker. The color of the voxel under the pointer becomes the
 *   active color; the grid is not modified and no gesture starts.
 * - Move without pressing: shows the hover cursor of the active tool, repeated on the
 *   mirror cells the click would also act on. The cursor is computed again when the
 *   camera moves under a still pointer.
 * - The mirror planes of the active symmetry axes are shown by the viewport.
 * - Any change of the store revision (command, undo, redo) redraws the modified chunks.
 *
 * Nothing happens while the store has no session or its scene is not the one the
 * viewport draws. A gesture whose scene is closed or replaced before its release is
 * dropped: nothing is written to the scene that took its place and no command is
 * recorded; the voxels a stroke had already laid stay in the scene it was drawn on.
 * While the store has an editing lock, a press edits nothing, picks no
 * color (hidden voxels of later steps could be picked) and is reported through
 * `notifyEditRefused`, and no hover cursor is shown. The other mouse buttons are left to
 * the camera.
 *
 * @param viewport - Viewport to drive, usually the `ViewportEngine`.
 * @param store - Editing store to read and to record commands in; the application store
 *   by default.
 * @returns A function that detaches the controller: listeners removed, cursor and mirror
 *   planes hidden. A stroke in progress is recorded first, when its scene is still the
 *   one being edited; a box in progress is dropped.
 */
export function attachEditingController(
  viewport: EditingViewport,
  store: StoreApi<EditingState> = editingStore,
): () => void {
  const { canvas } = viewport;
  let active: ActiveStroke | ActiveBox | null = null;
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

  /** Computes the block the box in progress would create now. */
  const planActiveBox = (box: ActiveBox): BoxPlan | null =>
    planBox(box.scene.grid.size, box.start, box.end, box.symmetry);

  /** Computes the preview of the box in progress: the block and its mirror images. */
  const boxCursor = (box: ActiveBox): CursorAppearance | null => {
    const plan = planActiveBox(box);
    if (plan === null) return null;
    return {
      cell: plan.region.min,
      size: plan.size,
      // A box too large to be created is outlined but not filled.
      fill: plan.exceedsLimit ? null : box.scene.palette.getColor(box.activeColor),
      outline: 'default',
      ...(plan.mirrors.length > 0 && { mirrors: plan.mirrors.map(({ min }) => min) }),
    };
  };

  /** Computes the hover cursor for the last known pointer position. */
  const cursorUnderPointer = (): CursorAppearance | null => {
    if (active?.kind === 'box') return boxCursor(active);
    const session = currentSession();
    // During a stroke the edited cells themselves show what the tool does.
    if (session === null || lastPointer === null || active !== null) return null;
    const { scene } = session;
    const { activeTool, activeColor, symmetry, editLock } = store.getState();
    // A preview would promise an edit that the lock refuses.
    if (editLock !== null) return null;
    const hit = pick(scene.grid, lastPointer.clientX, lastPointer.clientY);
    const cursor = resolveToolCursor(scene, activeTool, activeColor, hit, symmetry);
    if (cursor === null) return null;
    return {
      cell: cursor.cell,
      fill: cursor.fillColor === null ? null : scene.palette.getColor(cursor.fillColor),
      outline: cursor.outline,
      ...(cursor.mirrors.length > 0 && { mirrors: cursor.mirrors }),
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

  /** Applies the stroke in progress to the cell under a pointer position. */
  const applyStroke = (stroke: ToolStroke, event: PointerEvent): void => {
    // Picking against the stroke, not the grid: see `ToolStroke`.
    if (stroke.apply(pick(stroke, event.clientX, event.clientY))) viewport.syncChunks();
  };

  /** Moves the far corner of the box in progress to the cell under a pointer position. */
  const dragBox = (box: ActiveBox, event: PointerEvent): void => {
    const ray = viewport.pointerRay(event.clientX, event.clientY);
    if (ray === null) return;
    // The box writes nothing before the release: the grid is still as the gesture found it.
    const corner = resolveBoxCorner(box.scene.grid, ray.origin, ray.direction);
    if (corner === null) return;
    box.end = corner;
    store.getState().setBoxPreview(planActiveBox(box));
  };

  /** Ends the gesture in progress without recording anything more than what is written. */
  const releaseGesture = (): void => {
    active = null;
    store.getState().setStrokeActive(false);
    store.getState().setBoxPreview(null);
  };

  /**
   * Ends the stroke in progress and records it as one command, unless its scene was
   * closed or replaced during the drag: the command belongs to the grid the stroke was
   * drawn on, and executing it would write its cells into the scene now being edited.
   * The stroke is then dropped, with nothing written to that scene nor recorded.
   */
  const finishStroke = ({ stroke, scene }: ActiveStroke): void => {
    releaseGesture();
    if (currentSession()?.scene !== scene) return;
    store.getState().execute(stroke.finish());
  };

  /**
   * Ends the box in progress and creates its block as one command. A block above
   * `MAX_BOX_VOXELS` creates nothing and is reported through `notifyBoxRefused`.
   */
  const finishBox = (box: ActiveBox): void => {
    releaseGesture();
    // The scene may have been closed or replaced during the drag.
    if (currentSession()?.scene !== box.scene) return;
    const plan = planActiveBox(box);
    if (plan?.exceedsLimit === true) {
      // The preview is gone with the gesture: without this, nothing would say why.
      store.getState().notifyBoxRefused(plan);
      return;
    }
    const edits = resolveBoxEdits(
      box.scene,
      box.activeColor,
      box.start,
      box.end,
      box.symmetry,
    );
    if (edits.length > 0) store.getState().execute(createCommand(box.scene.grid, edits));
  };

  /**
   * Ends the gesture in progress, if any.
   *
   * @param commit - `false` drops a box instead of creating it. A stroke is recorded
   *   either way, since its voxels are already written, as long as its scene is still
   *   the one being edited (see `finishStroke`).
   */
  const finishGesture = (commit: boolean): void => {
    if (active === null) return;
    if (active.kind === 'stroke') finishStroke(active);
    else if (commit) finishBox(active);
    else releaseGesture();
    refreshCursor();
  };

  /** Makes the color of the voxel under a pointer position the active color. */
  const pickColor = (scene: Scene, event: PointerEvent): void => {
    const hit = pick(scene.grid, event.clientX, event.clientY);
    const color = resolvePickedColor(scene, hit);
    if (color !== null) store.getState().setActiveColor(color);
  };

  /** Recolors the region of the voxel under a pointer position, as one command. */
  const fill = (scene: Scene, activeColor: number, event: PointerEvent): void => {
    const hit = pick(scene.grid, event.clientX, event.clientY);
    const edits = resolveFillEdits(scene, activeColor, hit);
    if (edits.length > 0) store.getState().execute(createCommand(scene.grid, edits));
  };

  /** Marks a gesture as started and keeps receiving its pointer outside the canvas. */
  const beginGesture = (gesture: ActiveStroke | ActiveBox): void => {
    active = gesture;
    store.getState().setStrokeActive(true);
    // Keeps the gesture alive, and ends it properly, when the pointer leaves the canvas.
    canvas.setPointerCapture(gesture.pointerId);
  };

  const onPointerDown = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (event.button !== LEFT_BUTTON || active !== null) return;
    const session = currentSession();
    if (session === null) return;
    const { scene } = session;
    const { activeTool, activeColor, symmetry, editLock } = store.getState();
    if (editLock !== null) {
      store.getState().notifyEditRefused();
      return;
    }
    if (event.altKey) {
      pickColor(scene, event);
      return;
    }
    if (activeTool === 'fill') {
      fill(scene, activeColor, event);
      return;
    }
    const { pointerId } = event;
    if (activeTool === 'box') {
      const hit = pick(scene.grid, event.clientX, event.clientY);
      const corner = resolveToolEdit(scene, 'add', activeColor, hit);
      if (corner === null) return;
      const start = { x: corner.x, y: corner.y, z: corner.z };
      const box: ActiveBox = {
        kind: 'box',
        pointerId,
        scene,
        activeColor,
        symmetry,
        start,
        end: start,
      };
      beginGesture(box);
      store.getState().setBoxPreview(planActiveBox(box));
    } else {
      const stroke = new ToolStroke(scene, activeTool, activeColor, symmetry);
      beginGesture({ kind: 'stroke', stroke, pointerId, scene });
      applyStroke(stroke, event);
    }
    refreshCursor();
  };

  const onPointerMove = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (active?.pointerId === event.pointerId) {
      if (active.kind === 'stroke') applyStroke(active.stroke, event);
      else dragBox(active, event);
    }
    refreshCursor();
  };

  const onPointerEnd = (event: PointerEvent): void => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    // Releasing another button (camera) during a gesture must not end it.
    if (active?.pointerId !== event.pointerId) return;
    const released = event.type === 'pointerup';
    if (released && event.button !== LEFT_BUTTON) return;
    // The far corner of a box is the cell pointed at the release.
    if (released && active.kind === 'box') dragBox(active, event);
    finishGesture(released);
  };

  const onPointerLeave = (): void => {
    lastPointer = null;
    refreshCursor();
  };

  // Listened on the document: the focus may be anywhere while the mouse drags in the view.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || active?.kind !== 'box') return;
    event.preventDefault();
    finishGesture(false);
  };

  /** Shows the mirror planes of the symmetry setting, when the viewport can draw them. */
  const showSymmetryPlanes = (symmetry: SymmetryAxes): void => {
    viewport.setSymmetryPlanes?.(symmetry);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    if (state.revision !== previous.revision) viewport.syncChunks();
    if (state.symmetry !== previous.symmetry) showSymmetryPlanes(state.symmetry);
    // A new tool, color, symmetry, scene, lock or grid content changes what the next
    // click would do.
    refreshCursor();
  });
  // The cell under a still pointer changes when the camera moves.
  const stopCameraListener = viewport.onCameraChange(refreshCursor);
  showSymmetryPlanes(store.getState().symmetry);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  canvas.addEventListener('pointerleave', onPointerLeave);
  const { ownerDocument } = canvas;
  ownerDocument.addEventListener('keydown', onKeyDown);

  return () => {
    finishGesture(false);
    unsubscribe();
    stopCameraListener();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerEnd);
    canvas.removeEventListener('pointercancel', onPointerEnd);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    ownerDocument.removeEventListener('keydown', onKeyDown);
    lastPointer = null;
    shownCursor = '';
    viewport.setCursor(null);
    showSymmetryPlanes(NO_SYMMETRY);
  };
}
