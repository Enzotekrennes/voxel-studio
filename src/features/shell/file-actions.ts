/**
 * Extension point of the top bar for the file actions built by later features (open,
 * save, .vox import and export, .glb export, PNG capture at the size of the viewport or
 * at twice that size). Exposes the action ids, the
 * handler type and the description of each button. An action without a handler is shown
 * disabled; passing a handler to `EditorShell` enables its button and its shortcut.
 */
import type { Scene } from '../scene';
import type { ViewportEngine } from '../viewport';

/** File actions of the top bar. */
export type FileActionId =
  | 'open'
  | 'save'
  | 'importVox'
  | 'exportGlb'
  | 'exportVox'
  | 'capturePng'
  | 'capturePngDouble';

/** What a file action receives when it runs. */
export interface FileActionContext {
  /** Scene being edited. To replace it (open, import), call `editingStore.openScene`. */
  readonly scene: Scene;
  /** Engine of the viewport, for the capture; `null` while the viewport is not ready. */
  readonly engine: ViewportEngine | null;
}

/**
 * Runs a file action. While the returned promise is pending, the button shows its
 * loading state and cannot be clicked again. A rejection is reported to the user as an
 * unexpected error; expected failures (invalid file) should be reported by the handler
 * itself with `toast.error` and resolve normally.
 */
export type FileActionHandler = (context: FileActionContext) => void | Promise<void>;

/** Handlers of the file actions that are available; missing ones are disabled. */
export type FileActions = Partial<Readonly<Record<FileActionId, FileActionHandler>>>;

/** How a file action is presented. */
export interface FileActionDescription {
  /** Name of the button or menu item, in French. */
  readonly label: string;
  /** Shortcut shown in the tooltip, when the action has one. */
  readonly shortcut?: string;
}

/** Labels and shortcuts of the file actions (design.md, top bar). */
export const FILE_ACTION_DESCRIPTIONS: Readonly<
  Record<FileActionId, FileActionDescription>
> = {
  open: { label: 'Ouvrir', shortcut: 'Ctrl+O' },
  save: { label: 'Enregistrer', shortcut: 'Ctrl+S' },
  importVox: { label: 'Importer .vox' },
  exportGlb: { label: '.glb avec étapes' },
  exportVox: { label: '.vox' },
  capturePng: { label: 'Capture PNG' },
  capturePngDouble: { label: 'Capture PNG ×2' },
};

/** Tooltip of a file action whose feature is not plugged in yet. */
export const UNAVAILABLE_REASON = 'Pas encore disponible';
