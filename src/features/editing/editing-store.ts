/**
 * Editing state shared by the interface and the viewport: the scene being edited with
 * its undo/redo history, the active tool, the active color, the symmetry setting, the
 * preview of the box being dragged, the last box refused for its size and the editing
 * lock.
 * Exposes the application store (`editingStore`), its React hook (`useEditingStore`) and
 * `createEditingStore` for isolated instances in tests. The store holds no tool logic
 * (see `tools.ts`) and no step rules; it is the one place through which commands, undo
 * and redo go, so that every consumer learns that the grid changed. The lock is generic:
 * the store enforces it but does not decide when editing must be locked (the steps
 * feature does, during replay).
 */
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

import { CommandHistory, MAX_COLOR_INDEX, type Command, type Scene } from '../scene';

import type { BoxPlan } from './box';
import { NO_SYMMETRY, type SymmetryAxes, type SymmetryAxis } from './symmetry';
import type { ToolId } from './tools';

/** Tool selected when the editor opens: building starts by placing voxels. */
export const DEFAULT_TOOL: ToolId = 'add';

/** Color index selected when the editor opens: the first color of the palette. */
export const DEFAULT_ACTIVE_COLOR = 1;

/** The scene being edited and the history of the commands executed on it. */
export interface EditingSession {
  /** Scene the tools write to. */
  readonly scene: Scene;
  /**
   * Undo/redo history of that scene. Read it freely; execute, undo and redo through the
   * store actions, otherwise `canUndo`, `canRedo` and `revision` are not updated.
   */
  readonly history: CommandHistory;
}

/**
 * Why editing is currently refused. Set by the feature that locks editing, shown by the
 * interface.
 */
export interface EditLock {
  /**
   * Stable identifier of the reason, namespaced by the feature that set the lock (for
   * example `steps/earlier-step`). The interface maps it to the message shown to the user.
   */
  readonly code: string;
  /** Technical explanation in English, for logs and tests; not shown to the user. */
  readonly reason: string;
}

/** State and actions of the editing store. */
export interface EditingState {
  /** Scene being edited with its history, or `null` when no scene is open. */
  readonly session: EditingSession | null;
  /** Tool the left mouse button drives. */
  readonly activeTool: ToolId;
  /** Color index used by the Add, Paint, Box and Fill tools, 1 to 255. */
  readonly activeColor: number;
  /**
   * Axes whose mirror is on. While an axis is on, Add, Remove, Paint and Box also act on
   * the mirror image of each cell across the center plane of the grid on that axis; with
   * several axes, on every combination. Fill is never mirrored. All off by default.
   */
  readonly symmetry: SymmetryAxes;
  /**
   * Block the Box tool would create if the button were released now, or `null` when no
   * box is being dragged or the block lies entirely outside the grid. Written by the
   * pointer controller; the interface reads it to show the dimensions of the box.
   */
  readonly boxPreview: BoxPlan | null;
  /**
   * Block of the last box that was released while it covered more cells than
   * `MAX_BOX_VOXELS`, and so created nothing; `null` while no box was refused. Each
   * refusal publishes a new object: subscribe to it to tell the user why nothing was
   * created.
   */
  readonly refusedBox: BoxPlan | null;
  /** Whether there is a command to undo. */
  readonly canUndo: boolean;
  /** Whether there is an undone command to redo. */
  readonly canRedo: boolean;
  /**
   * Whether a press-drag-release gesture of a tool is in progress. Undo and redo are
   * refused meanwhile: the gesture has written voxels that are not yet in the history.
   */
  readonly strokeActive: boolean;
  /**
   * Reason why editing is refused, or `null` when the scene can be edited. While it is
   * set, `execute`, `undo` and `redo` do nothing, the pointer controller starts no tool
   * gesture and shows no hover cursor.
   */
  readonly editLock: EditLock | null;
  /**
   * Counter incremented each time an edit is refused because of `editLock`: a click with
   * a tool, `execute`, `undo` or `redo`. Subscribe to it to tell the user why nothing
   * happened, with the message matching `editLock.code`.
   */
  readonly refusedEditCount: number;
  /**
   * Counter incremented each time the voxels of the session change through this store
   * (command executed, undo, redo) and when a scene is opened or closed. Subscribe to it
   * to react to edits: refresh the viewport, save, recount voxels.
   */
  readonly revision: number;

  /**
   * Makes a scene the one being edited, with an empty history.
   *
   * @param scene - Scene to edit. The store keeps this object; it does not copy it.
   * @remarks Replaces the previous session and its history; keeps the active tool, the
   *   active color and the symmetry setting; increments `revision`. A tool gesture in
   *   progress on the previous scene is not carried over: `strokeActive` and `boxPreview`
   *   are reset, and the pointer controller records nothing of it on the new scene.
   */
  openScene(scene: Scene): void;

  /**
   * Closes the session: no scene is edited until `openScene` is called again.
   *
   * @remarks Drops the history; increments `revision`.
   */
  closeScene(): void;

  /**
   * Selects the tool driven by the left mouse button.
   *
   * @param tool - Tool to activate.
   */
  setActiveTool(tool: ToolId): void;

  /**
   * Selects the color used by the Add and Paint tools.
   *
   * @param color - Color index, an integer from 1 to 255.
   * @throws RangeError when the index is not an integer from 1 to 255; the active color
   *   is left unchanged.
   */
  setActiveColor(color: number): void;

  /**
   * Turns the mirror of one axis on or off; the other axes are left as they are.
   *
   * @param axis - Axis the mirror plane is perpendicular to.
   * @param enabled - `true` to mirror edits on that axis from the next gesture on.
   * @remarks Allowed while editing is locked: it is a setting, not an edit. A gesture in
   *   progress keeps the symmetry it started with.
   */
  setSymmetryAxis(axis: SymmetryAxis, enabled: boolean): void;

  /**
   * Inverts the mirror of one axis; see `setSymmetryAxis`.
   *
   * @param axis - Axis the mirror plane is perpendicular to.
   */
  toggleSymmetryAxis(axis: SymmetryAxis): void;

  /**
   * Publishes the block the Box tool is about to create; see `boxPreview`. Called by the
   * pointer controller only.
   *
   * @param plan - Block under the drag, or `null` when there is none.
   */
  setBoxPreview(plan: BoxPlan | null): void;

  /**
   * Records that a box was released while too large to be created, so that the
   * interface can say why nothing happened; see `refusedBox`. Called by the pointer
   * controller only, once per refused gesture.
   *
   * @param plan - Block the gesture spanned, above the bound (`exceedsLimit`).
   * @remarks Publishes a copy of `plan` in `refusedBox`, so that two refusals in a row
   *   are told apart even when they span the same block.
   */
  notifyBoxRefused(plan: BoxPlan): void;

  /**
   * Marks the start or the end of a tool gesture; see `strokeActive`.
   *
   * @param active - `true` when a gesture starts, `false` when it ends.
   */
  setStrokeActive(active: boolean): void;

  /**
   * Locks or unlocks editing; see `editLock`.
   *
   * @param lock - Reason why editing is refused from now on, or `null` to allow it again.
   * @throws Error when asked to lock during a tool gesture (`strokeActive`): the gesture
   *   has already written voxels and must be recorded first. Check `strokeActive` before
   *   locking.
   */
  setEditLock(lock: EditLock | null): void;

  /**
   * Records that the user tried to edit while editing is locked, so that the interface
   * can say why; see `refusedEditCount`.
   *
   * @remarks Increments `refusedEditCount`. Does nothing when editing is not locked.
   */
  notifyEditRefused(): void;

  /**
   * Applies a command to the scene and records it for undo.
   *
   * @param command - Command created for the grid of the session.
   * @returns `true` when the command was recorded; `false` when it has no change, no
   *   scene is open or editing is locked (counted in `refusedEditCount`).
   * @throws SceneError when the command does not fit the grid.
   * @remarks Writes to the grid, empties the redo stack, increments `revision`.
   */
  execute(command: Command): boolean;

  /**
   * Reverts the most recent command.
   *
   * @returns `true` when a command was undone; `false` when there was none, no scene is
   *   open, a tool gesture is in progress or editing is locked (counted in
   *   `refusedEditCount`).
   * @remarks Writes to the grid and increments `revision`.
   */
  undo(): boolean;

  /**
   * Applies again the most recently undone command.
   *
   * @returns `true` when a command was redone; `false` when there was none, no scene is
   *   open, a tool gesture is in progress or editing is locked (counted in
   *   `refusedEditCount`).
   * @remarks Writes to the grid and increments `revision`.
   */
  redo(): boolean;
}

/**
 * Creates an independent editing store, with no scene open, the default tool, the
 * default color, symmetry off and editing unlocked. The application uses the shared {@link editingStore}; tests create
 * their own.
 *
 * @returns The store.
 */
export function createEditingStore(): StoreApi<EditingState> {
  return createStore<EditingState>()((set, get) => {
    /** Publishes the state of the history after it changed the grid. */
    const publishHistory = (history: CommandHistory): void => {
      set((state) => ({
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        revision: state.revision + 1,
      }));
    };

    /** Tells whether editing is locked, and counts the refusal when it is. */
    const refusedByLock = (): boolean => {
      if (get().editLock === null) return false;
      set((state) => ({ refusedEditCount: state.refusedEditCount + 1 }));
      return true;
    };

    return {
      session: null,
      activeTool: DEFAULT_TOOL,
      activeColor: DEFAULT_ACTIVE_COLOR,
      symmetry: NO_SYMMETRY,
      boxPreview: null,
      refusedBox: null,
      canUndo: false,
      canRedo: false,
      strokeActive: false,
      editLock: null,
      refusedEditCount: 0,
      revision: 0,

      openScene(scene) {
        set((state) => ({
          session: { scene, history: new CommandHistory(scene.grid) },
          canUndo: false,
          canRedo: false,
          strokeActive: false,
          boxPreview: null,
          revision: state.revision + 1,
        }));
      },

      closeScene() {
        set((state) => ({
          session: null,
          canUndo: false,
          canRedo: false,
          strokeActive: false,
          boxPreview: null,
          revision: state.revision + 1,
        }));
      },

      setActiveTool(tool) {
        set({ activeTool: tool });
      },

      setActiveColor(color) {
        if (!Number.isInteger(color) || color < 1 || color > MAX_COLOR_INDEX) {
          throw new RangeError(
            `Invalid active color ${String(color)}: expected a palette index from 1 to ${String(MAX_COLOR_INDEX)}.`,
          );
        }
        set({ activeColor: color });
      },

      setSymmetryAxis(axis, enabled) {
        if (get().symmetry[axis] === enabled) return;
        set((state) => ({ symmetry: { ...state.symmetry, [axis]: enabled } }));
      },

      toggleSymmetryAxis(axis) {
        get().setSymmetryAxis(axis, !get().symmetry[axis]);
      },

      setBoxPreview(plan) {
        if (get().boxPreview !== plan) set({ boxPreview: plan });
      },

      notifyBoxRefused(plan) {
        set({ refusedBox: { ...plan } });
      },

      setStrokeActive(active) {
        set({ strokeActive: active });
      },

      setEditLock(lock) {
        if (lock !== null && get().strokeActive) {
          throw new Error(
            `Cannot lock editing (${lock.code}) during a tool gesture: record the gesture first, or check strokeActive before locking.`,
          );
        }
        set({ editLock: lock });
      },

      notifyEditRefused() {
        refusedByLock();
      },

      execute(command) {
        const { session } = get();
        if (session === null || refusedByLock()) return false;
        if (!session.history.execute(command)) return false;
        publishHistory(session.history);
        return true;
      },

      undo() {
        const { session, strokeActive } = get();
        if (session === null || strokeActive || refusedByLock()) return false;
        if (!session.history.undo()) return false;
        publishHistory(session.history);
        return true;
      },

      redo() {
        const { session, strokeActive } = get();
        if (session === null || strokeActive || refusedByLock()) return false;
        if (!session.history.redo()) return false;
        publishHistory(session.history);
        return true;
      },
    };
  });
}

/** Editing store of the application. Non-React code reads and subscribes to it directly. */
export const editingStore = createEditingStore();

/**
 * Reads a part of the application editing store from a React component, and renders the
 * component again when that part changes.
 *
 * @param selector - Picks the value the component needs, for example
 *   `(state) => state.activeTool`. Return a stored value or a primitive, not a new
 *   object, so the component only renders when it changes.
 * @returns The selected value.
 */
export function useEditingStore<T>(selector: (state: EditingState) => T): T {
  return useStore(editingStore, selector);
}
