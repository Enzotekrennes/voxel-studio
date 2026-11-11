/**
 * Top bar of the editor: product name, name of the scene with its save status, scene and
 * file actions, undo and redo, the switch of the maquette preview, PNG capture and
 * shortcut help. Exposes `TopBar`. Undo and redo act on the editing store and are
 * disabled while editing is locked (step replay); file actions come from the
 * `FileActions` extension point and are disabled when absent; the switch acts on the
 * render mode store of the viewport.
 */
import { Button, MenuButton, Toggle, type MenuItem } from '../../components/ui';
import { editingStore, useEditingStore } from '../editing';
import { useUnsavedChanges } from '../storage';
import {
  maquetteUnavailableReasonText,
  renderModeStore,
  useRenderModeStore,
} from '../viewport/maquette';

import {
  FILE_ACTION_DESCRIPTIONS,
  UNAVAILABLE_REASON,
  type FileActionId,
  type FileActions,
} from './file-actions';
import { editLockMessage } from './edit-lock';

/** Props of {@link TopBar}. */
export interface TopBarProps {
  /** Handlers of the available file actions; see `FileActions`. */
  readonly fileActions: FileActions;
  /** File action running now, shown in its loading state; `null` when none. */
  readonly pendingAction: FileActionId | null;
  /** Runs a file action that has a handler. */
  readonly onFileAction: (id: FileActionId) => void;
  /** Opens the "Nouvelle scène" dialog. */
  readonly onNewScene: () => void;
  /** Opens the shortcut help. */
  readonly onShowShortcuts: () => void;
}

/** Action ids of the Exporter menu, in display order. */
const EXPORT_ACTIONS: readonly FileActionId[] = ['exportGlb', 'exportVox'];

/**
 * Shows the name of the scene being edited and whether it has changes not saved in a
 * project file: a colored dot with its text, never the color alone (design.md). From
 * 1280 to 1439px of window width, where the buttons show their labels and the bar is
 * full, "Modifications non enregistrées" is displayed as "Non enregistré".
 *
 * @returns The block, or nothing while no scene is open.
 */
function SceneStatus() {
  const name = useEditingStore((state) => state.session?.scene.name);
  const unsavedChanges = useUnsavedChanges();
  if (name === undefined) return null;
  return (
    <div className="topbar__scene">
      <span className="topbar__scene-name" title={name}>
        {name}
      </span>
      <span
        className={unsavedChanges ? 'save-status save-status--unsaved' : 'save-status'}
        title={
          unsavedChanges
            ? 'Des modifications ne sont pas enregistrées dans un fichier (Ctrl+S). La scène reste sauvegardée automatiquement dans ce navigateur.'
            : "Aucune modification depuis la création, l'ouverture ou le dernier enregistrement dans un fichier."
        }
      >
        <span className="save-status__dot" aria-hidden="true" />
        {unsavedChanges ? (
          <>
            <span className="save-status__full">Modifications non enregistrées</span>
            {/* Shown instead of the full text where the labelled buttons leave no room. */}
            <span className="save-status__short" aria-hidden="true">
              Non enregistré
            </span>
          </>
        ) : (
          'Enregistré'
        )}
      </span>
    </div>
  );
}

/**
 * Switch between the editing view and the maquette preview of the viewport. Editing
 * goes on in both. Once the preview turned out unable to run on the graphics card, the
 * switch is off and disabled, with the reason in its tooltip. Its label shows from
 * 1600px of window width: below, the labelled buttons leave it no room, and the scene
 * name and its save status would be squeezed out; the name is then in the tooltip.
 *
 * @returns The switch.
 */
function MaquetteToggle() {
  const mode = useRenderModeStore((state) => state.mode);
  const availability = useRenderModeStore((state) => state.availability);
  return (
    <Toggle
      label="Aperçu maquette"
      checked={mode === 'maquette'}
      labelVisibility="widest-only"
      tooltipPlacement="bottom-end"
      disabled={!availability.available}
      disabledReason={
        availability.available
          ? undefined
          : maquetteUnavailableReasonText(availability.reason)
      }
      onChange={(checked) => {
        renderModeStore.getState().setMode(checked ? 'maquette' : 'edit');
      }}
    />
  );
}

/**
 * Renders the 48px top bar. Below 1280px of window width the labelled buttons collapse
 * to icons, their name moving to the tooltip and the accessible name.
 *
 * @param props - See {@link TopBarProps}.
 * @returns The `<header>` landmark of the editor.
 */
export function TopBar({
  fileActions,
  pendingAction,
  onFileAction,
  onNewScene,
  onShowShortcuts,
}: TopBarProps) {
  const canUndo = useEditingStore((state) => state.canUndo);
  const canRedo = useEditingStore((state) => state.canRedo);
  const editLock = useEditingStore((state) => state.editLock);
  const lockReason = editLock === null ? undefined : editLockMessage(editLock);

  /** Props of a button bound to a file action, enabled only when it has a handler. */
  const fileButton = (id: FileActionId) => {
    const description = FILE_ACTION_DESCRIPTIONS[id];
    return {
      label: description.label,
      shortcut: description.shortcut,
      disabled: fileActions[id] === undefined,
      disabledReason: UNAVAILABLE_REASON,
      loading: pendingAction === id,
      onClick: () => {
        onFileAction(id);
      },
    };
  };

  const exportItems: MenuItem[] = EXPORT_ACTIONS.filter(
    (id) => fileActions[id] !== undefined,
  ).map((id) => ({
    id,
    label: FILE_ACTION_DESCRIPTIONS[id].label,
    onSelect: () => {
      onFileAction(id);
    },
  }));
  const exporting = pendingAction !== null && EXPORT_ACTIONS.includes(pendingAction);

  return (
    <header className="topbar">
      <h1 className="topbar__brand">Voxel Studio</h1>
      <SceneStatus />

      <div className="topbar__group" role="group" aria-label="Fichier">
        <Button
          label="Nouveau"
          icon="newScene"
          variant="ghost"
          labelVisibility="wide-only"
          shortcut="Ctrl+Alt+N"
          onClick={onNewScene}
        />
        <Button
          {...fileButton('open')}
          icon="open"
          variant="ghost"
          labelVisibility="wide-only"
        />
        <Button
          {...fileButton('save')}
          icon="save"
          variant="ghost"
          labelVisibility="wide-only"
        />
      </div>

      <div className="topbar__group" role="group" aria-label="Échanges">
        <Button
          {...fileButton('importVox')}
          icon="importFile"
          variant="ghost"
          labelVisibility="wide-only"
        />
        <MenuButton
          label="Exporter"
          icon="exportFile"
          variant="ghost"
          labelVisibility="wide-only"
          items={exportItems}
          disabled={exportItems.length === 0}
          disabledReason={UNAVAILABLE_REASON}
          loading={exporting}
        />
      </div>

      <div className="topbar__group" role="group" aria-label="Historique">
        <Button
          label="Annuler"
          icon="undo"
          variant="ghost"
          labelVisibility="hidden"
          shortcut="Ctrl+Z"
          disabled={!canUndo || editLock !== null}
          disabledReason={lockReason ?? 'Rien à annuler'}
          onClick={() => {
            editingStore.getState().undo();
          }}
        />
        <Button
          label="Rétablir"
          icon="redo"
          variant="ghost"
          labelVisibility="hidden"
          shortcut="Ctrl+Y"
          disabled={!canRedo || editLock !== null}
          disabledReason={lockReason ?? 'Rien à rétablir'}
          onClick={() => {
            editingStore.getState().redo();
          }}
        />
      </div>

      <div className="topbar__end">
        <MaquetteToggle />
        <Button
          {...fileButton('capturePng')}
          icon="capture"
          variant="ghost"
          labelVisibility="wide-only"
          tooltipPlacement="bottom-end"
        />
        <Button
          label="Raccourcis"
          icon="keyboard"
          variant="ghost"
          labelVisibility="hidden"
          shortcut="?"
          tooltipPlacement="bottom-end"
          onClick={onShowShortcuts}
        />
      </div>
    </header>
  );
}
