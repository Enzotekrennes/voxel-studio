/**
 * Editor shell: lays out the top bar, the tool column, the 3D viewport, the palette
 * panel and the slot of the step timeline; wires the viewport to the editing tools, to
 * the step replay and to the render mode (editing view or maquette preview), runs the
 * keyboard shortcuts (including N, next step), tells why an edit was refused or why the
 * maquette preview is unavailable, and hosts the dialogs and messages. Exposes
 * `EditorShell`.
 * Below 1024px of width, or without WebGL 2, a full-screen message replaces the editor.
 * File formats are not handled here: file actions plug in through props; the timeline
 * itself is given through the `timeline` prop. While a box is dragged, the hint at the
 * bottom of the viewport shows its dimensions, and says when it is too large to be
 * created; a message says it again when such a box is released. The shell only tells
 * the storage feature about palette edits and reads from it whether the scene has
 * unsaved changes.
 */
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { Icon, ToastRegion, toast } from '../../components/ui';
import {
  attachEditingController,
  attachEditingShortcuts,
  editingStore,
  useEditingStore,
} from '../editing';
import { createScene } from '../scene';
import { attachStepsController, attachStepsShortcuts } from '../steps';
import { notifyPaletteEdited, useUnsavedChanges } from '../storage';
import { Viewport, isWebGL2Available, type ViewportEngine } from '../viewport';
import {
  attachRenderModeController,
  maquetteUnavailableMessage,
  type MaquetteUnavailableReason,
} from '../viewport/maquette';

import {
  FILE_ACTION_DESCRIPTIONS,
  type FileActionId,
  type FileActions,
} from './file-actions';
import { boxLimitMessage, boxRefusedMessage, formatBoxSize } from './box-size-text';
import { editLockMessage, reportEditRefused, reportNextStepResult } from './edit-lock';
import { NewSceneDialog } from './NewSceneDialog';
import { Notice } from './Notice';
import { PalettePanel } from './PalettePanel';
import { DEFAULT_SCENE_SIZE } from './scene-size';
import { attachShellShortcuts, type ShellShortcut } from './shell-shortcuts';
import { ShortcutsDialog } from './ShortcutsDialog';
import { TOOL_DESCRIPTIONS, Toolbar } from './Toolbar';
import { TopBar } from './TopBar';
import { useWideWindow } from './use-wide-window';
import { ViewportErrorBoundary } from './ViewportErrorBoundary';
import './shell.css';

/** Props of {@link EditorShell}. */
export interface EditorShellProps {
  /**
   * Handlers of the file actions of the top bar (open, save, import, export, capture).
   * Missing actions are shown disabled. Keep the object stable across renders.
   */
  readonly fileActions?: FileActions;
  /**
   * Content of the bottom band, under the viewport and the side panels: the step
   * timeline. The band is not rendered while this is absent.
   */
  readonly timeline?: ReactNode;
}

/** No file action plugged in yet. */
const NO_FILE_ACTIONS: FileActions = {};

/** Dialog shown over the editor, if any. */
type OpenDialog = 'newScene' | 'shortcuts' | null;

/**
 * Moves the keyboard focus to the 3D view: its canvas, which takes the camera keys, or
 * the viewport area itself when the canvas is missing (3D failed to start).
 */
function focusViewport(area: HTMLElement | null): void {
  const canvas = area?.querySelector('canvas');
  if (canvas instanceof HTMLCanvasElement) canvas.focus();
  else area?.focus();
}

/** Opens the empty 32³ scene of the first launch, unless a scene is already open. */
function openFirstScene(): void {
  if (editingStore.getState().session !== null) return;
  editingStore.getState().openScene(
    createScene({
      x: DEFAULT_SCENE_SIZE,
      y: DEFAULT_SCENE_SIZE,
      z: DEFAULT_SCENE_SIZE,
    }),
  );
}

/**
 * Tells the user why an edit did nothing: each time the editing store counts a refusal
 * caused by its lock (click with a tool, undo, redo during a replay), and each time it
 * reports a box released while too large to be created.
 *
 * @returns A function that stops listening.
 * @remarks Shows a warning toast per refusal, not repeated while the same one is on
 *   screen.
 */
function attachRefusalMessages(): () => void {
  return editingStore.subscribe((state, previous) => {
    if (state.refusedBox !== null && state.refusedBox !== previous.refusedBox) {
      reportEditRefused(boxRefusedMessage(state.refusedBox));
    }
    if (state.refusedEditCount === previous.refusedEditCount) return;
    if (state.editLock !== null) reportEditRefused(editLockMessage(state.editLock));
  });
}

/**
 * Tells the user that the maquette preview cannot run, and that editing goes on. Shown
 * until closed: it explains why the switch of the top bar just turned itself off.
 *
 * @param reason - Why the preview cannot run.
 */
function reportMaquetteUnavailable(reason: MaquetteUnavailableReason): void {
  toast.warning(maquetteUnavailableMessage(reason), { persistent: true, unique: true });
}

/** The editor itself, for windows of 1024px and more with WebGL 2. */
function Editor({
  fileActions,
  timeline,
}: Required<Pick<EditorShellProps, 'fileActions'>> & Pick<EditorShellProps, 'timeline'>) {
  const session = useEditingStore((state) => state.session);
  const activeTool = useEditingStore((state) => state.activeTool);
  const editLock = useEditingStore((state) => state.editLock);
  const boxPreview = useEditingStore((state) => state.boxPreview);
  const unsavedChanges = useUnsavedChanges();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [pendingAction, setPendingAction] = useState<FileActionId | null>(null);
  const viewportRef = useRef<HTMLElement>(null);
  const engineRef = useRef<ViewportEngine | null>(null);
  // Whether the 3D view has an engine: it has none before its first start, nor while
  // the message of a failed start replaces it.
  const [viewportReady, setViewportReady] = useState(false);
  const detachControllers = useRef<(() => void) | null>(null);
  const rebuildFrame = useRef<number | null>(null);

  useEffect(openFirstScene, []);
  useEffect(attachRefusalMessages, []);

  useEffect(
    () => () => {
      if (rebuildFrame.current !== null) cancelAnimationFrame(rebuildFrame.current);
    },
    [],
  );

  // The viewport takes the focus at start (design.md), once the first scene is shown,
  // so that the camera keys and the shortcuts work at once.
  const sceneShown = session !== null;
  const initialFocusDone = useRef(false);
  useEffect(() => {
    if (!sceneShown || initialFocusDone.current) return;
    initialFocusDone.current = true;
    focusViewport(viewportRef.current);
  }, [sceneShown]);

  // Stable identity: the viewport recreates its engine when this callback changes.
  // One editing controller and one steps controller at a time, those of the live engine:
  // a second steps controller would make the replay advance twice as fast. The render
  // mode controller shows the new engine in the mode the user chose.
  const connectEngine = useCallback((engine: ViewportEngine | null) => {
    detachControllers.current?.();
    detachControllers.current = null;
    engineRef.current = engine;
    setViewportReady(engine !== null);
    if (engine === null) return;
    const detachEditing = attachEditingController(engine);
    const detachSteps = attachStepsController(engine);
    const detachRenderMode = attachRenderModeController(
      engine,
      reportMaquetteUnavailable,
    );
    detachControllers.current = () => {
      detachEditing();
      detachSteps();
      detachRenderMode();
    };
  }, []);

  const onPaletteEdited = useCallback(() => {
    notifyPaletteEdited();
    // The color picker fires many changes per second: redraw at most once per frame.
    if (rebuildFrame.current !== null) return;
    rebuildFrame.current = requestAnimationFrame(() => {
      rebuildFrame.current = null;
      engineRef.current?.rebuildAllChunks();
    });
  }, []);

  const runFileAction = (id: FileActionId): boolean => {
    const handler = fileActions[id];
    if (handler === undefined || session === null) return false;
    if (pendingAction !== null) return true;
    setPendingAction(id);
    const context = { scene: session.scene, engine: engineRef.current };
    Promise.resolve()
      .then(() => handler(context))
      .catch((error: unknown) => {
        console.error(`File action "${id}" failed.`, error);
        toast.error(
          `« ${FILE_ACTION_DESCRIPTIONS[id].label} » a échoué de façon inattendue. Réessayez ; si le problème persiste, rechargez la page.`,
        );
      })
      .finally(() => {
        setPendingAction(null);
      });
    return true;
  };

  const runShellShortcut = useEffectEvent((shortcut: ShellShortcut): boolean => {
    if (shortcut === 'newScene') setDialog('newScene');
    else if (shortcut === 'help') setDialog('shortcuts');
    else return runFileAction(shortcut);
    return true;
  });

  // Shortcuts are off while a dialog is open: its keys belong to the dialog.
  useEffect(() => {
    if (dialog !== null) return;
    const detachEditing = attachEditingShortcuts();
    const detachSteps = attachStepsShortcuts(reportNextStepResult);
    const detachShell = attachShellShortcuts((shortcut) => runShellShortcut(shortcut));
    return () => {
      detachEditing();
      detachSteps();
      detachShell();
    };
  }, [dialog]);

  // While editing is locked, the hint says how to edit again instead of what a click does.
  const toolHint =
    editLock === null
      ? (TOOL_DESCRIPTIONS.find((tool) => tool.id === activeTool)?.hint ?? '')
      : editLockMessage(editLock);
  const boxWarning = boxPreview === null ? null : boxLimitMessage(boxPreview);

  return (
    <div className="editor">
      <a
        className="skip-link"
        href="#viewport"
        onClick={(event) => {
          event.preventDefault();
          focusViewport(viewportRef.current);
        }}
      >
        Aller au viewport
      </a>

      <div className="editor__top">
        <TopBar
          fileActions={fileActions}
          pendingAction={pendingAction}
          viewportReady={viewportReady}
          onFileAction={runFileAction}
          onNewScene={() => {
            setDialog('newScene');
          }}
          onShowShortcuts={() => {
            setDialog('shortcuts');
          }}
        />
      </div>

      <div className="editor__tools">
        <Toolbar />
      </div>

      <main
        id="viewport"
        ref={viewportRef}
        className="editor__viewport"
        // Not a tab stop: the canvas inside is. Focusable by script when 3D failed.
        tabIndex={-1}
        aria-label="Vue 3D de la scène"
        aria-describedby="viewport-hint"
      >
        <ViewportErrorBoundary>
          {session === null ? null : (
            <Viewport scene={session.scene} onEngineChange={connectEngine} />
          )}
        </ViewportErrorBoundary>
        <p id="viewport-hint" className="viewport-hint">
          {boxPreview === null ? (
            <>
              <span>{toolHint}</span>
              <span className="viewport-hint__secondary">
                Clic droit glissé : tourner · Molette : zoom
              </span>
            </>
          ) : (
            <>
              <span className="viewport-hint__size" data-testid="box-size">
                {formatBoxSize(boxPreview.size)}
              </span>
              {boxWarning === null ? null : (
                <span className="viewport-hint__warning" data-testid="box-warning">
                  <Icon name="warning" />
                  {boxWarning}
                </span>
              )}
              <span className="viewport-hint__secondary">
                {boxWarning === null
                  ? 'Relâcher : créer · Échap : annuler'
                  : 'Échap : annuler'}
              </span>
            </>
          )}
        </p>
        <p className="visually-hidden" aria-live="polite">
          {boxWarning}
        </p>
        <ToastRegion />
      </main>

      <div className="editor__palette">
        {session === null ? null : (
          <PalettePanel palette={session.scene.palette} onColorEdited={onPaletteEdited} />
        )}
      </div>

      {timeline === undefined ? null : (
        <footer className="editor__timeline">{timeline}</footer>
      )}

      <NewSceneDialog
        open={dialog === 'newScene'}
        unsavedChanges={unsavedChanges}
        onSaveFirst={
          fileActions.save === undefined
            ? undefined
            : () => {
                runFileAction('save');
              }
        }
        onClose={() => {
          setDialog(null);
        }}
      />
      <ShortcutsDialog
        open={dialog === 'shortcuts'}
        onClose={() => {
          setDialog(null);
        }}
      />
    </div>
  );
}

/**
 * Renders the whole editor, or the full-screen message that replaces it when the window
 * is narrower than 1024px or the browser has no WebGL 2. On first launch, opens an
 * empty 32 × 32 × 32 scene with the default palette.
 *
 * @param props - See {@link EditorShellProps}.
 * @returns The editor or the message.
 * @remarks Listens to the keyboard on the window (tool, undo/redo, next step, new
 *   scene, help and available file shortcuts) while no dialog is open; drives the step
 *   threshold, the replay clock and the render mode of the viewport; shows a message
 *   each time an edit is refused because editing is locked or a box is released while
 *   too large to be created, and once when the maquette preview turns out to be
 *   unavailable.
 */
export function EditorShell({
  fileActions = NO_FILE_ACTIONS,
  timeline,
}: EditorShellProps) {
  const wide = useWideWindow();
  const [webglAvailable] = useState(isWebGL2Available);

  if (!webglAvailable) {
    return (
      <main className="app-notice">
        <Notice tone="alert">
          <p>
            Ce navigateur ne peut pas afficher la 3D (WebGL 2 désactivé ou absent).
            Essayez une version récente de Chrome, Firefox ou Edge.
          </p>
        </Notice>
      </main>
    );
  }

  if (!wide) {
    return (
      <main className="app-notice">
        <Notice tone="info">
          <h1 className="notice__title">Voxel Studio</h1>
          <p>
            Voxel Studio se manipule à la souris et au clavier, sur un écran d&apos;au
            moins 1024&nbsp;px de large.
          </p>
        </Notice>
      </main>
    );
  }

  return <Editor fileActions={fileActions} timeline={timeline} />;
}
