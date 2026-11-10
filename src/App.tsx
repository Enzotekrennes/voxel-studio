/**
 * Root component of Voxel Studio: loads the design tokens and base styles, then renders
 * the editor shell with the step timeline and the file actions available in this build.
 * Features that add a file action (open, save, .vox, .glb, PNG capture) plug it in here;
 * the shell itself stays unaware of formats and storage.
 */
import './styles/tokens.css';
import './styles/base.css';
import './App.css';
import { EditorShell, Timeline, type FileActions } from './features/shell';

/**
 * Handlers of the top-bar file actions. Empty for now: Ouvrir, Enregistrer, Importer
 * .vox, Exporter and Capture PNG are shown disabled until their feature adds a handler.
 */
const FILE_ACTIONS: FileActions = {};

/**
 * Renders the application: the editor, or the full-screen message that replaces it on
 * narrow windows or without WebGL 2. On first launch an empty 32³ scene is opened, at
 * step 1.
 *
 * @returns The application root.
 */
export function App() {
  return <EditorShell fileActions={FILE_ACTIONS} timeline={<Timeline />} />;
}
