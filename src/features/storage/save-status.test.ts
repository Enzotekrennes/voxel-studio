/**
 * Unit tests of the save status: which events leave the scene with changes not saved in
 * a file, which ones clear the status, and that each of them is counted for the
 * automatic save.
 */
import { beforeEach, expect, test } from 'vitest';

import { editingStore } from '../editing';
import { createCommand, createScene, setSceneSteps } from '../scene';
import { stepsStore } from '../steps';

import {
  markSavedToFile,
  markUnsavedChanges,
  notifyPaletteEdited,
  saveStatusStore,
} from './save-status';

/** Lays one voxel on the ground of the open scene, at its current step. */
function layVoxel(x: number): void {
  const scene = editingStore.getState().session?.scene;
  if (scene === undefined) throw new Error('No scene is open.');
  editingStore
    .getState()
    .execute(
      createCommand(scene.grid, [{ x, y: 0, z: 0, color: 3, step: scene.currentStep }]),
    );
}

/** Runs an action and tells how many changes were counted meanwhile. */
function changesDuring(action: () => void): number {
  const before = saveStatusStore.getState().changeCount;
  action();
  return saveStatusStore.getState().changeCount - before;
}

beforeEach(() => {
  editingStore.getState().closeScene();
  editingStore.getState().openScene(createScene({ x: 8, y: 8, z: 8 }));
});

test('a scene just opened has no unsaved change, even with several steps', () => {
  layVoxel(0);
  const scene = createScene({ x: 8, y: 8, z: 8 });
  scene.grid.setVoxel(0, 0, 0, 1, 1);
  setSceneSteps(scene, 3, 3);

  const changes = changesDuring(() => {
    editingStore.getState().openScene(scene);
  });

  expect(stepsStore.getState().stepCount).toBe(3);
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
  expect(changes).toBe(1);
});

test('editing voxels, undoing and redoing leave unsaved changes', () => {
  expect(
    changesDuring(() => {
      layVoxel(0);
    }),
  ).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);

  markSavedToFile();
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);

  expect(changesDuring(() => editingStore.getState().undo())).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);

  markSavedToFile();
  editingStore.getState().redo();
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
});

test('a new step leaves unsaved changes', () => {
  layVoxel(0);
  markSavedToFile();

  const changes = changesDuring(() => {
    expect(stepsStore.getState().nextStep().ok).toBe(true);
  });

  expect(changes).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
});

test('replaying the steps or choosing a tool is not a change', () => {
  layVoxel(0);
  stepsStore.getState().nextStep();
  layVoxel(1);
  markSavedToFile();

  const changes = changesDuring(() => {
    stepsStore.getState().goToStep(1);
    stepsStore.getState().stop();
    editingStore.getState().setActiveTool('paint');
    editingStore.getState().setActiveColor(9);
  });

  expect(changes).toBe(0);
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
});

test('a palette edit and an imported scene are reported by their feature', () => {
  expect(changesDuring(notifyPaletteEdited)).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);

  editingStore.getState().openScene(createScene({ x: 4, y: 4, z: 4 }));
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
  expect(changesDuring(markUnsavedChanges)).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
});

test('saving to a file is counted, so that the status is stored with the scene', () => {
  layVoxel(0);

  expect(changesDuring(markSavedToFile)).toBe(1);
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
});

test('closing the scene clears the status', () => {
  layVoxel(0);

  editingStore.getState().closeScene();

  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
});
