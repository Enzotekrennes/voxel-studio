/**
 * Tracks whether the scene being edited has changes that are not saved in a project
 * file, and counts every change so that the automatic save knows when to write.
 * Exposes the store (`saveStatusStore`), the React hook `useUnsavedChanges`, and the
 * functions other features call to report what the stores cannot tell:
 * `notifyPaletteEdited`, `markUnsavedChanges`, `markSavedToFile`.
 *
 * Changes are detected by listening to the editing store (voxels: `revision`; another
 * scene: `session`) and to the steps store (step counters). Opening a scene, whatever
 * its origin, starts with no unsaved change; a feature that opens a scene not backed by
 * a project file (import of another format) calls `markUnsavedChanges` afterwards.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

import { editingStore } from '../editing';
import { stepsStore } from '../steps';

/** State of the save status store. */
export interface SaveStatusState {
  /**
   * Whether the scene changed since it was created, opened from or saved to a project
   * file. The automatic save in the browser does not clear it.
   */
  readonly unsavedChanges: boolean;
  /**
   * Counter incremented each time something worth saving happened: voxels, step
   * counters or palette changed, another scene was opened, or the scene was saved to a
   * file. Subscribe to it to save the scene.
   */
  readonly changeCount: number;
}

/** Save status of the application. Non-React code reads and subscribes to it directly. */
export const saveStatusStore = createStore<SaveStatusState>()(() => ({
  unsavedChanges: false,
  changeCount: 0,
}));

/** Records one change and whether it leaves the scene with unsaved changes. */
function recordChange(unsavedChanges: boolean): void {
  saveStatusStore.setState((state) => ({
    unsavedChanges,
    changeCount: state.changeCount + 1,
  }));
}

let trackedSession = editingStore.getState().session;
let trackedRevision = editingStore.getState().revision;

/**
 * Records what a change of the editing or steps store means for the save status.
 * Another session is another scene, which starts without unsaved change; a new revision
 * or new step counters on the same session are an edit. The session is compared first on
 * every call because opening a scene also reloads the step counters and bumps the
 * revision, which must not count as edits.
 *
 * @param stepCountersChanged - Whether the call comes from a change of step counters.
 */
function onStoreChange(stepCountersChanged: boolean): void {
  const { session, revision } = editingStore.getState();
  if (session !== trackedSession) {
    trackedSession = session;
    trackedRevision = revision;
    recordChange(false);
    return;
  }
  if (revision === trackedRevision && !stepCountersChanged) return;
  trackedRevision = revision;
  if (session !== null) recordChange(true);
}

editingStore.subscribe(() => {
  onStoreChange(false);
});

stepsStore.subscribe((state, previous) => {
  if (
    state.currentStep !== previous.currentStep ||
    state.stepCount !== previous.stepCount
  ) {
    onStoreChange(true);
  }
});

/**
 * Reports that a color of the scene palette was edited. Palette edits do not go through
 * the editing store, so the component that edits the palette calls this.
 *
 * @remarks Marks the scene as having unsaved changes and triggers the automatic save.
 */
export function notifyPaletteEdited(): void {
  recordChange(true);
}

/**
 * Marks the scene as having changes not saved in a project file. Call it after opening
 * a scene that does not come from a project file, such as an imported `.vox` model.
 *
 * @remarks Triggers the automatic save.
 */
export function markUnsavedChanges(): void {
  recordChange(true);
}

/**
 * Marks the scene as saved in a project file: no unsaved change until the next edit.
 *
 * @remarks Triggers the automatic save, which stores this status with the scene.
 */
export function markSavedToFile(): void {
  recordChange(false);
}

/**
 * Tells a React component whether the scene has changes not saved in a project file,
 * and renders it again when that changes.
 *
 * @returns `true` when there are unsaved changes.
 */
export function useUnsavedChanges(): boolean {
  return useStore(saveStatusStore, (state) => state.unsavedChanges);
}
