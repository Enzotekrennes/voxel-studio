/**
 * Top bar of the editor: product name, name of the scene with its save status, scene and
 * file actions, undo and redo, the switch of the maquette preview, PNG capture (at the
 * size of the viewport, or at twice that size from its menu) and shortcut help. Exposes
 * `TopBar`. Undo and redo act on the editing store and are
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
  /**
   * Whether the 3D view is running. While it is not (before its first start, or while
   * the message of a failed start replaces it), the switch of the maquette preview is
   * off and disabled: there is nothing to show the preview in.
   */
  readonly viewportReady: boolean;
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
 * 1280 to 1599px of window width, where the buttons show their labels and the bar is
 * full (from 1440px with the label of the preview switch too), "Modifications non
 * enregistrées" is displayed as "Non enregistré".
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

/** Why the switch of the preview is disabled while the 3D view is not running. */
const VIEWPORT_DOWN_REASON = "Indisponible : la vue 3D n'a pas démarré";

/** Props of {@link MaquetteToggle}. */
interface MaquetteToggleProps {
  /** Whether the 3D view is running; see `TopBarProps.viewportReady`. */
  readonly viewportReady: boolean;
}

/**
 * Switch between the editing view and the maquette preview of the viewport. Editing
 * goes on in both. Once the preview turned out unable to run on the graphics card, the
 * switch is off and disabled, with the reason in its tooltip. It is off and disabled
 * too, with its own reason, while the 3D view is not running: the mode chosen is kept
 * for when the view starts. Its label shows from 1440px of window width, the reference
 * layout, where the capture buttons give it their room (see {@link CaptureButtons});
 * below, the labelled buttons leave it none, and the scene name would be squeezed out:
 * the name of the switch is then in its tooltip.
 *
 * @param props - See {@link MaquetteToggleProps}.
 * @returns The switch.
 */
function MaquetteToggle({ viewportReady }: MaquetteToggleProps) {
  const mode = useRenderModeStore((state) => state.mode);
  const availability = useRenderModeStore((state) => state.availability);
  let disabledReason: string | undefined;
  if (!availability.available) {
    disabledReason = maquetteUnavailableReasonText(availability.reason);
  } else if (!viewportReady) {
    disabledReason = VIEWPORT_DOWN_REASON;
  }
  return (
    <Toggle
      label="Aperçu maquette"
      checked={viewportReady && mode === 'maquette'}
      labelVisibility="reference-only"
      tooltipPlacement="bottom-end"
      disabled={disabledReason !== undefined}
      disabledReason={disabledReason}
      onChange={(checked) => {
        renderModeStore.getState().setMode(checked ? 'maquette' : 'edit');
      }}
    />
  );
}

/** Action ids of the PNG capture, the size of the viewport first. */
const CAPTURE_ACTIONS: readonly FileActionId[] = ['capturePng', 'capturePngDouble'];

/** Text of the items of the capture size menu, in the order of `CAPTURE_ACTIONS`. */
const CAPTURE_SIZE_LABELS: Readonly<Partial<Record<FileActionId, string>>> = {
  capturePng: '×1 · taille de la vue',
  capturePngDouble: '×2 · double taille',
};

/** Props of {@link CaptureButtons}. */
interface CaptureButtonsProps {
  /** Handlers of the available file actions; the two capture actions are read. */
  readonly fileActions: FileActions;
  /** File action running now, `null` when none. */
  readonly pendingAction: FileActionId | null;
  /** Runs a file action that has a handler. */
  readonly onFileAction: (id: FileActionId) => void;
}

/**
 * Split button of the PNG capture: "Capture PNG" captures at the size of the viewport in
 * one click; the chevron next to it opens the menu of sizes (×1, ×2). Both are icons
 * only up to 1599px of window width, the label "Capture PNG" in their tooltip, so that
 * the switch of the preview keeps its label at 1440px. While a capture runs, the main
 * button shows its loading state and the menu is disabled.
 *
 * @param props - See {@link CaptureButtonsProps}.
 * @returns The two buttons, side by side.
 */
function CaptureButtons({
  fileActions,
  pendingAction,
  onFileAction,
}: CaptureButtonsProps) {
  const capturing = pendingAction !== null && CAPTURE_ACTIONS.includes(pendingAction);
  const sizeItems: MenuItem[] = CAPTURE_ACTIONS.filter(
    (id) => fileActions[id] !== undefined,
  ).map((id) => ({
    id,
    label: CAPTURE_SIZE_LABELS[id] ?? FILE_ACTION_DESCRIPTIONS[id].label,
    onSelect: () => {
      onFileAction(id);
    },
  }));
  return (
    <div className="topbar__capture">
      <Button
        label={FILE_ACTION_DESCRIPTIONS.capturePng.label}
        icon="capture"
        variant="ghost"
        labelVisibility="widest-only"
        tooltipPlacement="bottom-end"
        disabled={fileActions.capturePng === undefined}
        disabledReason={UNAVAILABLE_REASON}
        loading={capturing}
        onClick={() => {
          onFileAction('capturePng');
        }}
      />
      <MenuButton
        label="Taille de la capture"
        variant="ghost"
        labelVisibility="hidden"
        tooltipPlacement="bottom-end"
        align="end"
        items={sizeItems}
        disabled={sizeItems.length === 0 || capturing}
        disabledReason={capturing ? 'Capture en cours' : UNAVAILABLE_REASON}
      />
    </div>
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
  viewportReady,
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
        <MaquetteToggle viewportReady={viewportReady} />
        <CaptureButtons
          fileActions={fileActions}
          pendingAction={pendingAction}
          onFileAction={onFileAction}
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
