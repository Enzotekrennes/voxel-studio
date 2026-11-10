/**
 * "Raccourcis" dialog: every keyboard shortcut and mouse gesture of the editor, grouped
 * by theme, opened with "?" or the keyboard button of the top bar. Exposes
 * `ShortcutsDialog`; the list itself is `SHORTCUT_GROUPS`.
 */
import { Button, Dialog } from '../../components/ui';

import { SHORTCUT_GROUPS } from './shell-shortcuts';

/** Props of {@link ShortcutsDialog}. */
export interface ShortcutsDialogProps {
  /** Whether the dialog is shown. */
  readonly open: boolean;
  /** Closes the dialog (Fermer or Escape). */
  readonly onClose: () => void;
}

/**
 * Renders the shortcut help as a modal dialog with one list per group.
 *
 * @param props - See {@link ShortcutsDialogProps}.
 * @returns The modal dialog.
 */
export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  return (
    <Dialog open={open} title="Raccourcis" onClose={onClose} className="shortcuts">
      <div className="shortcuts__groups">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} className="shortcuts__group">
            <h3 className="shortcuts__title">{group.title}</h3>
            <dl className="shortcuts__list">
              {group.entries.map((entry) => (
                <div key={entry.keys} className="shortcuts__entry">
                  <dt>
                    <kbd className="shortcuts__keys">{entry.keys}</kbd>
                  </dt>
                  <dd className="shortcuts__action">{entry.action}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <div className="dialog__actions">
        <Button label="Fermer" variant="primary" onClick={onClose} />
      </div>
    </Dialog>
  );
}
