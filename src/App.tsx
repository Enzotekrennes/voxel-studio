/**
 * Root component of Voxel Studio: loads the design tokens and base styles, then renders
 * the editor shell with the step timeline and the file actions available in this build.
 * Features that add a file action (open, save, .vox, .glb, PNG capture) plug it in here;
 * the shell itself stays unaware of file formats. Also restores the scene saved in the
 * browser before the editor is shown.
 */
import './styles/tokens.css';
import './styles/base.css';
import './App.css';
import { exportGlb } from './features/formats/glb';
import { exportVox, importVox } from './features/formats/vox';
import { EditorShell, Timeline, type FileActions } from './features/shell';
import { openProject, saveProject, useSceneStorage } from './features/storage';
import { capturePng, createCapturePngAction } from './features/viewport/maquette';

/** Handlers of the top-bar file actions. */
const FILE_ACTIONS: FileActions = {
  open: openProject,
  save: saveProject,
  importVox,
  exportGlb,
  exportVox,
  capturePng,
  // Twice the pixels of the viewport on each side, for a sharper still.
  capturePngDouble: createCapturePngAction(2),
};

/**
 * Renders the application: the editor, or the full-screen message that replaces it on
 * narrow windows or without WebGL 2. The scene saved in the browser by a previous visit
 * is restored first; on first launch, or when nothing usable was saved, an empty 32³
 * scene is opened, at step 1.
 *
 * @returns The application root; nothing during the few milliseconds the saved scene
 *   takes to be read.
 * @remarks Saves the scene in the browser after each change while mounted.
 */
export function App() {
  const storageReady = useSceneStorage();
  if (!storageReady) return null;
  return <EditorShell fileActions={FILE_ACTIONS} timeline={<Timeline />} />;
}
