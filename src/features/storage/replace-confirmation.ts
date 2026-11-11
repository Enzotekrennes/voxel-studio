/**
 * Confirmation asked before a file replaces a scene whose changes are not saved in a
 * project file. Exposes `confirmReplacingScene`, called by the file actions that open
 * another scene ("Ouvrir", "Importer .vox"). The question is asked with the native
 * confirmation box of the browser; this function is the single place to change to ask
 * it with a dialog of the editor instead.
 */
import { saveStatusStore } from './save-status';

/**
 * Asks the user to confirm that a file may replace the scene being edited, when that
 * scene has changes not saved in a project file.
 *
 * @param fileName - Name of the file about to be opened, shown in the question.
 * @returns `true` when the scene can be replaced: it has no unsaved change (nothing is
 *   asked) or the user accepted to lose them; `false` when the user refused.
 * @remarks Blocks the page while the confirmation box is open. Call it once the file is
 *   known to be valid, so that a refused file never asks the question.
 */
export function confirmReplacingScene(fileName: string): boolean {
  if (!saveStatusStore.getState().unsavedChanges) return true;
  return window.confirm(
    `La scène actuelle n'est pas enregistrée dans un fichier. La remplacer par « ${fileName} » ?`,
  );
}
