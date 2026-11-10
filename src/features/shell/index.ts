/**
 * Public API of the editor shell: the `EditorShell` component that lays out the editor,
 * the file-action extension point of its top bar, and the shortcut list of the help
 * dialog. Other features import from here only.
 */
export { EditorShell, type EditorShellProps } from './EditorShell';
export {
  FILE_ACTION_DESCRIPTIONS,
  type FileActionContext,
  type FileActionHandler,
  type FileActionId,
  type FileActions,
} from './file-actions';
export {
  SHORTCUT_GROUPS,
  type ShortcutEntry,
  type ShortcutGroup,
} from './shell-shortcuts';
