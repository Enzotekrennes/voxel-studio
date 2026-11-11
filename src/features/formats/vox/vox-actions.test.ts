/**
 * Unit tests of the "Importer .vox" and "Exporter .vox" file actions, with the file
 * picker, the download and the confirmation box replaced by stubs: a valid file
 * replaces the scene and reports its voxels, an invalid one leaves the scene intact
 * with an error message, a valid model too heavy to be displayed is refused the same
 * way, unsaved changes ask for a confirmation, and the export downloads a file that
 * reads back and warns about the build steps.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../../components/ui';
import { editingStore } from '../../editing';
import { createCommand, createScene, setSceneSteps, type Scene } from '../../scene';
import { downloadFile, pickFile, saveStatusStore } from '../../storage';
import {
  HEAVY_CHECKERBOARD_SIZE,
  createCheckerboardScene,
} from '../../storage/test-support';

import {
  referenceVoxBytes,
  sizeChunk,
  toBuffer,
  voxFile,
  voxelsChunk,
} from './test-support';
import { exportVox, importVox } from './vox-actions';
import { MAX_VOX_FILE_BYTES, readVox } from './vox-reader';
import { writeVox } from './vox-writer';

vi.mock('../../storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../storage')>()),
  pickFile: vi.fn(),
  downloadFile: vi.fn(),
}));

/** Scene currently open in the editing store. */
function openScene(): Scene {
  const scene = editingStore.getState().session?.scene;
  if (scene === undefined) throw new Error('No scene is open.');
  return scene;
}

/** Opens an empty 8³ scene named "En cours", without unsaved change. */
function openEmptyScene(): Scene {
  const scene = createScene({ x: 8, y: 8, z: 8 }, 'En cours');
  editingStore.getState().openScene(scene);
  return scene;
}

/** Opens a 8³ scene named "En cours" holding one voxel laid through the store. */
function openEditedScene(): Scene {
  const scene = openEmptyScene();
  editingStore
    .getState()
    .execute(createCommand(scene.grid, [{ x: 1, y: 0, z: 1, color: 5, step: 1 }]));
  return scene;
}

/** Makes the file picker answer with a file of the given content. */
function chooseFile(content: ArrayBuffer, name = 'phare.vox'): void {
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
  vi.spyOn(toast, 'warning');
  vi.spyOn(toast, 'info');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
  vi.mocked(pickFile).mockReset();
  vi.mocked(downloadFile).mockReset();
});

test('importing a valid file opens its model as an unsaved scene named after it', async () => {
  const current = openEmptyScene();
  const confirm = answerConfirmation(false);
  chooseFile(toBuffer(referenceVoxBytes()), 'Phare du port.VOX');

  await importVox({ scene: current, engine: null });

  expect(pickFile).toHaveBeenCalledWith('.vox');
  expect(openScene()).not.toBe(current);
  expect(openScene().name).toBe('Phare du port');
  expect(openScene().grid.size).toEqual({ x: 3, y: 5, z: 4 });
  expect(openScene().grid.getVoxel(0, 4, 3)).toEqual({ color: 255, step: 1 });
  expect(openScene().stepCount).toBe(1);
  expect(editingStore.getState().canUndo).toBe(false);
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
  expect(toast.success).toHaveBeenCalledWith('« Phare du port.VOX » importé · 3 voxels.');
  expect(toast.error).not.toHaveBeenCalled();
  // The scene replaced had nothing to lose: no question was asked.
  expect(confirm).not.toHaveBeenCalled();
});

test('importing a file with several models warns that only the first was read', async () => {
  const current = openEmptyScene();
  chooseFile(
    voxFile(
      sizeChunk(2, 2, 2),
      voxelsChunk([0, 0, 0, 1]),
      sizeChunk(2, 2, 2),
      voxelsChunk([1, 1, 1, 2], [0, 1, 0, 2]),
    ),
  );

  await importVox({ scene: current, engine: null });

  expect(openScene().grid.voxelCount).toBe(1);
  expect(toast.warning).toHaveBeenCalledWith(
    '« phare.vox » importé · 1 voxel. Le fichier contient 2 modèles : seul le premier a été importé.',
    { persistent: true },
  );
  expect(toast.success).not.toHaveBeenCalled();
});

test.each([
  [
    'a truncated file',
    toBuffer(referenceVoxBytes().subarray(0, 70)),
    'fichier incomplet',
  ],
  [
    'a file of another format',
    toBuffer(new TextEncoder().encode('{"version":1}')),
    "son contenu n'est pas celui d'un fichier MagicaVoxel",
  ],
  [
    'a voxel outside the model',
    voxFile(sizeChunk(2, 2, 2), voxelsChunk([2, 0, 0, 1])),
    'un voxel est en dehors du modèle',
  ],
])(
  'importing %s shows an error and leaves the scene intact',
  async (_case, content, reason) => {
    const current = openEditedScene();
    const confirm = answerConfirmation(true);
    chooseFile(content, 'cassé.vox');

    await importVox({ scene: current, engine: null });

    expect(openScene()).toBe(current);
    expect(current.grid.getVoxel(1, 0, 1)).toEqual({ color: 5, step: 1 });
    expect(editingStore.getState().canUndo).toBe(true);
    expect(toast.error).toHaveBeenCalledTimes(1);
    const message = vi.mocked(toast.error).mock.calls[0]?.[0] ?? '';
    expect(message).toContain(
      "Import impossible : « cassé.vox » n'est pas un fichier .vox lisible",
    );
    expect(message).toContain(reason);
    expect(message).toContain("La scène en cours n'a pas été modifiée.");
    expect(toast.success).not.toHaveBeenCalled();
    // A refused file never asks whether it may replace the scene.
    expect(confirm).not.toHaveBeenCalled();
  },
);

test('a valid model too heavy to be displayed is refused and the scene stays intact', async () => {
  // Regression: such a file used to be opened, and meshing it froze or crashed the tab.
  const current = openEditedScene();
  const confirm = answerConfirmation(true);
  const written = writeVox(createCheckerboardScene(HEAVY_CHECKERBOARD_SIZE));
  if (!written.ok) throw new Error('The heavy model could not be written.');
  chooseFile(written.data, 'damier.vox');
  const statusBefore = saveStatusStore.getState();

  await importVox({ scene: current, engine: null });

  expect(openScene()).toBe(current);
  expect(current.grid.voxelCount).toBe(1);
  expect(editingStore.getState().canUndo).toBe(true);
  // Nothing to save again: the automatic save keeps the scene being edited.
  expect(saveStatusStore.getState()).toBe(statusBefore);
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(
    "Import impossible : le modèle de « damier.vox » est trop lourd à afficher (plus de 2,4 millions de faces visibles). Simplifiez-le dans MagicaVoxel, par exemple en réduisant le nombre de voxels isolés, puis réimportez-le. La scène en cours n'a pas été modifiée.",
  );
  expect(toast.success).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

test('a file over the size limit is refused without being read', async () => {
  const current = openEditedScene();
  const file = new File([toBuffer(referenceVoxBytes())], 'énorme.vox');
  Object.defineProperty(file, 'size', { value: MAX_VOX_FILE_BYTES + 1 });
  const readBytes = vi.spyOn(file, 'arrayBuffer');
  vi.mocked(pickFile).mockResolvedValue(file);

  await importVox({ scene: current, engine: null });

  expect(readBytes).not.toHaveBeenCalled();
  expect(openScene()).toBe(current);
  expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toContain(
    'fichier trop volumineux, 128 Mo au maximum',
  );
});

test('closing the picker without a choice does nothing', async () => {
  const current = openEditedScene();
  vi.mocked(pickFile).mockResolvedValue(null);

  await importVox({ scene: current, engine: null });

  expect(openScene()).toBe(current);
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
});

test('declining the confirmation keeps a scene that has unsaved changes', async () => {
  const current = openEditedScene();
  const confirm = answerConfirmation(false);
  chooseFile(toBuffer(referenceVoxBytes()));

  await importVox({ scene: current, engine: null });

  expect(confirm).toHaveBeenCalledWith(
    "La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « phare.vox » ?",
  );
  expect(openScene()).toBe(current);
  expect(editingStore.getState().canUndo).toBe(true);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

test('accepting the confirmation replaces a scene that has unsaved changes', async () => {
  const current = openEditedScene();
  answerConfirmation(true);
  chooseFile(toBuffer(referenceVoxBytes()));

  await importVox({ scene: current, engine: null });

  expect(openScene()).not.toBe(current);
  expect(openScene().grid.voxelCount).toBe(3);
});

test('exporting downloads a .vox file named after the scene that reads back', async () => {
  const current = openEditedScene();

  await exportVox({ scene: current, engine: null });

  expect(downloadFile).toHaveBeenCalledTimes(1);
  const [content, fileName, mediaType] = vi.mocked(downloadFile).mock.calls[0] ?? [];
  expect(fileName).toBe('En cours.vox');
  expect(mediaType).toBe('application/octet-stream');
  if (!(content instanceof ArrayBuffer)) throw new Error('No binary content.');
  const reread = readVox(content);
  expect(reread.ok && reread.scene.grid.getVoxel(1, 0, 1)).toEqual({ color: 5, step: 1 });
  expect(toast.success).toHaveBeenCalledWith('« En cours.vox » exporté · 1 voxel.');
  // A .vox file is not a project file: the scene still has unsaved changes.
  expect(saveStatusStore.getState().unsavedChanges).toBe(true);
});

test('exporting a scene with several steps says that they are not kept', async () => {
  const current = openEditedScene();
  current.grid.setVoxel(2, 0, 1, 6, 2);
  setSceneSteps(current, 2, 2);

  await exportVox({ scene: current, engine: null });

  expect(toast.success).toHaveBeenCalledWith(
    '« En cours.vox » exporté · 2 voxels. Les étapes ne sont pas conservées dans un fichier .vox.',
  );
});

test('exporting an empty scene downloads nothing and says why', async () => {
  const current = openEmptyScene();

  await exportVox({ scene: current, engine: null });

  expect(downloadFile).not.toHaveBeenCalled();
  expect(toast.info).toHaveBeenCalledWith('La scène est vide : rien à exporter.');
  expect(toast.success).not.toHaveBeenCalled();
});
