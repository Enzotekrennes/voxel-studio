/**
 * Public API of the storage feature: the `.voxstudio` project file (format, reading,
 * writing), the "Ouvrir" and "Enregistrer" file actions, the automatic save in the
 * browser with its restoration at start, the "unsaved changes" status, and the helpers
 * every file action shares (file picker, download, file name, confirmation before a
 * file replaces an unsaved scene). Other features import
 * from here only.
 */
export {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_DISABLED_MESSAGE,
  startSceneStorage,
  type AutosaveRecord,
  type SceneStorageOptions,
} from './autosave';
export { downloadFile, pickFile, sceneFileName } from './file-transfer';
export { openProject, projectErrorReason, saveProject } from './project-actions';
export {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_EXTENSION,
  PROJECT_FILE_VERSION,
  parseProject,
  projectFileSchema,
  serializeProject,
  type ProjectFile,
  type ProjectFileError,
  type ProjectFileErrorCode,
  type ProjectReadResult,
} from './project-file';
export { confirmReplacingScene } from './replace-confirmation';
export {
  markSavedToFile,
  markUnsavedChanges,
  notifyPaletteEdited,
  saveStatusStore,
  useUnsavedChanges,
  type SaveStatusState,
} from './save-status';
export { useSceneStorage } from './use-scene-storage';
