/**
 * Public API of the editor shell: the `EditorShell` component that lays out the editor,
 * the file-action extension point of its top bar, and the shortcut list of the help
 * dialog, and the step timeline given to its `timeline` slot. Other features import from
 * here only.
 *
 * @module
 */
export { EditorShell, type EditorShellProps } from './EditorShell';
export { Timeline } from './timeline/Timeline';
export {
  FILE_ACTION_DESCRIPTIONS,
  type FileActionContext,
  type FileActionDescription,
  type FileActionHandler,
  type FileActionId,
  type FileActions,
} from './file-actions';
export {
  SHORTCUT_GROUPS,
  type ShortcutEntry,
  type ShortcutGroup,
} from './shell-shortcuts';
