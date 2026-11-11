/**
 * Unit tests of the "Ouvrir" and "Enregistrer" file actions, with the file picker, the
 * download and the confirmation box replaced by stubs: a valid file replaces the scene
 * (after a confirmation when it has unsaved changes), an invalid one leaves it intact
 * with an error message, a valid scene too heavy to be displayed is refused the same
 * way, and saving downloads a file that reads back.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../components/ui';
import { editingStore } from '../editing';
import { createCommand, createScene, type Scene } from '../scene';

import { downloadFile, pickFile } from './file-transfer';
import { openProject, saveProject } from './project-actions';
import { MAX_PROJECT_FILE_BYTES, parseProject, serializeProject } from './project-file';
import { saveStatusStore } from './save-status';
import { HEAVY_CHECKERBOARD_SIZE, createCheckerboardScene } from './test-support';

vi.mock('./file-transfer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./file-transfer')>()),
  pickFile: vi.fn(),
  downloadFile: vi.fn(),
}));

/** Scene currently open in the editing store. */
function openScene(): Scene {
  const scene = editingStore.getState().session?.scene;
  if (scene === undefined) throw new Error('No scene is open.');
  return scene;
}

/** Opens a 8³ scene named "En cours" holding one voxel laid through the store. */
function openEditedScene(): Scene {
  const scene = createScene({ x: 8, y: 8, z: 8 }, 'En cours');
  editingStore.getState().openScene(scene);
  editingStore
    .getState()
    .execute(createCommand(scene.grid, [{ x: 1, y: 0, z: 1, color: 5, step: 1 }]));
  return scene;
}

/** Makes the file picker answer with a file of the given content. */
function chooseFile(content: string, name = 'maison.voxstudio'): void {
  vi.mocked(pickFile).mockResolvedValue(new File([content], name));
}

/** Makes the confirmation box answer, and returns the stub to check the question. */
function answerConfirmation(accepted: boolean) {
  return vi.spyOn(window, 'confirm').mockReturnValue(accepted);
}

beforeEach(() => {
  editingStore.getState().closeScene();
  vi.spyOn(toast, 'error');
  vi.spyOn(toast, 'success');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
  vi.mocked(pickFile).mockReset();
  vi.mocked(downloadFile).mockReset();
});

test('opening a valid file replaces the scene, with nothing left to save', async () => {
  const current = openEditedScene();
  const confirm = answerConfirmation(true);
  const saved = createScene({ x: 4, y: 5, z: 6 }, 'Maison');
  saved.grid.setVoxel(3, 4, 5, 9, 1);
  chooseFile(serializeProject(saved));

  await openProject({ scene: current, engine: null });

  expect(pickFile).toHaveBeenCalledWith('.voxstudio');
  expect(openScene()).not.toBe(current);
  expect(openScene().name).toBe('Maison');
  expect(openScene().grid.size).toEqual({ x: 4, y: 5, z: 6 });
  expect(openScene().grid.getVoxel(3, 4, 5)).toEqual({ color: 9, step: 1 });
  expect(editingStore.getState().canUndo).toBe(false);
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
  expect(toast.success).toHaveBeenCalledWith('« maison.voxstudio » ouvert.');
  expect(toast.error).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledWith(
    "La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « maison.voxstudio » ?",
  );
});

test('declining the confirmation keeps a scene that has unsaved changes', async () => {
  const current = openEditedScene();
  answerConfirmation(false);
  chooseFile(serializeProject(createScene({ x: 4, y: 5, z: 6 }, 'Maison')));

  await openProject({ scene: current, engine: null });

  expect(openScene()).toBe(current);
  expect(editingStore.getState().canUndo).toBe(true);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

test('a scene without unsaved change is replaced without a question', async () => {
  const current = createScene({ x: 8, y: 8, z: 8 }, 'En cours');
  editingStore.getState().openScene(current);
  const confirm = answerConfirmation(false);
  chooseFile(serializeProject(createScene({ x: 4, y: 5, z: 6 }, 'Maison')));

  await openProject({ scene: current, engine: null });

  expect(confirm).not.toHaveBeenCalled();
  expect(openScene().name).toBe('Maison');
});

test.each([
  [
    'a corrupted file',
    '{"version":1,"size":',
    "son contenu n'est pas celui d'un fichier",
  ],
  ['a file of another format', 'VOX \u0096\u0000', "son contenu n'est pas celui d'un"],
  ['a glTF file', '{"asset":{"version":"2.0"}}', 'des informations attendues'],
])(
  'opening %s shows an error and leaves the scene intact',
  async (_case, content, reason) => {
    const current = openEditedScene();
    const confirm = answerConfirmation(true);
    chooseFile(content, 'cassé.voxstudio');

    await openProject({ scene: current, engine: null });

    expect(openScene()).toBe(current);
    expect(current.grid.getVoxel(1, 0, 1)).toEqual({ color: 5, step: 1 });
    expect(editingStore.getState().canUndo).toBe(true);
    expect(saveStatusStore.getState().unsavedChanges).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(1);
    const message = vi.mocked(toast.error).mock.calls[0]?.[0] ?? '';
    expect(message).toContain(
      "Ouverture impossible : « cassé.voxstudio » n'est pas un fichier .voxstudio lisible",
    );
    expect(message).toContain(reason);
    expect(message).toContain("La scène en cours n'a pas été modifiée.");
    expect(toast.success).not.toHaveBeenCalled();
    // A refused file never asks whether it may replace the scene.
    expect(confirm).not.toHaveBeenCalled();
  },
);

test('a valid scene too heavy to be displayed is refused and the scene stays intact', async () => {
  // Regression: such a file used to be opened, and meshing it froze or crashed the tab.
  const current = openEditedScene();
  const confirm = answerConfirmation(true);
  chooseFile(
    serializeProject(createCheckerboardScene(HEAVY_CHECKERBOARD_SIZE)),
    'damier.voxstudio',
  );
  const statusBefore = saveStatusStore.getState();

  await openProject({ scene: current, engine: null });

  expect(openScene()).toBe(current);
  expect(current.grid.voxelCount).toBe(1);
  expect(editingStore.getState().canUndo).toBe(true);
  // Nothing to save again: the automatic save keeps the scene being edited.
  expect(saveStatusStore.getState()).toBe(statusBefore);
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(
    "Ouverture impossible : la scène de « damier.voxstudio » est trop lourde à afficher (plus de 2,4 millions de faces visibles). Ouvrez un fichier dont le modèle compte moins de voxels isolés. La scène en cours n'a pas été modifiée.",
  );
  expect(toast.success).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

test('a scene just under the weight limit is opened', async () => {
  // A filled block shows only its outer faces, however many voxels it holds.
  const current = createScene({ x: 8, y: 8, z: 8 }, 'En cours');
  editingStore.getState().openScene(current);
  const block = createScene({ x: 96, y: 96, z: 96 }, 'Bloc');
  for (let z = 0; z < 96; z += 1) {
    for (let y = 0; y < 96; y += 1) {
      for (let x = 0; x < 96; x += 1) block.grid.setVoxel(x, y, z, 1, 1);
    }
  }
  chooseFile(serializeProject(block), 'bloc.voxstudio');

  await openProject({ scene: current, engine: null });

  expect(openScene().name).toBe('Bloc');
  expect(openScene().grid.voxelCount).toBe(96 ** 3);
  expect(toast.error).not.toHaveBeenCalled();
});

test('a file over the size limit is refused without being read', async () => {
  const current = openEditedScene();
  const file = new File(['{}'], 'énorme.voxstudio');
  Object.defineProperty(file, 'size', { value: MAX_PROJECT_FILE_BYTES + 1 });
  const readText = vi.spyOn(file, 'text');
  vi.mocked(pickFile).mockResolvedValue(file);

  await openProject({ scene: current, engine: null });

  expect(readText).not.toHaveBeenCalled();
  expect(openScene()).toBe(current);
  expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toContain(
    'fichier trop volumineux, 128 Mo au maximum',
  );
});

test('closing the picker without a choice does nothing', async () => {
  const current = openEditedScene();
  vi.mocked(pickFile).mockResolvedValue(null);

  await openProject({ scene: current, engine: null });

  expect(openScene()).toBe(current);
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
});

test('saving downloads the scene under its name and clears the unsaved status', async () => {
  const current = openEditedScene();
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);

  await saveProject({ scene: current, engine: null });

  expect(downloadFile).toHaveBeenCalledTimes(1);
  const [content, fileName, mediaType] = vi.mocked(downloadFile).mock.calls[0] ?? [];
  expect(fileName).toBe('En cours.voxstudio');
  expect(mediaType).toBe('application/json');
  const reread = parseProject(typeof content === 'string' ? content : '');
  expect(reread.ok && reread.scene.grid.getVoxel(1, 0, 1)).toEqual({ color: 5, step: 1 });
  expect(saveStatusStore.getState().unsavedChanges).toBe(false);
  expect(toast.success).toHaveBeenCalledWith('« En cours.voxstudio » enregistré.');
});
