/**
 * Modal dialog built on the native `<dialog>` element: title, body, actions on the right.
 * Exposes `Dialog`. The browser traps the focus and dims the page; this component adds
 * Escape-as-cancel, always opens the dialog on its title, and gives the focus back to the
 * element that had it before opening.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';

import './dialog.css';

/** Props of {@link Dialog}. */
export interface DialogProps {
  /** Whether the dialog is shown. */
  readonly open: boolean;
  /** Title in French, 20px; also the accessible name of the dialog. */
  readonly title: string;
  /**
   * Called when the user dismisses the dialog with Escape. The parent closes it by
   * setting `open` to `false`; it should treat this as "Annuler".
   */
  readonly onClose: () => void;
  /** Body of the dialog; usually a form whose footer holds the actions. */
  readonly children: ReactNode;
  /** Extra class for the dialog element, for its width. */
  readonly className?: string;
}

/**
 * Puts a dialog that was just opened back on its start, title in view.
 *
 * The browser gives the focus to the first control of the dialog and scrolls to it; when
 * the content is taller than the window and that control sits below it (a lone "Fermer"
 * under a long list), the dialog would open scrolled to its end. Chromium also brings
 * back the scroll position the dialog had when it was last closed.
 *
 * @param dialog - The dialog, open and already focused by the browser.
 * @remarks Scrolls the dialog to its top. The focus stays on the control the browser
 *   chose when it is entirely in view from there; otherwise it moves to the dialog
 *   itself, from where the arrow and page keys scroll the content and Tab reaches the
 *   control.
 */
function showDialogStart(dialog: HTMLDialogElement): void {
  dialog.scrollTop = 0;
  const focused = document.activeElement;
  if (focused === null || focused === dialog || !dialog.contains(focused)) return;
  const inView =
    focused.getBoundingClientRect().bottom <= dialog.getBoundingClientRect().bottom;
  if (inView) return;
  dialog.focus({ preventScroll: true });
}

/**
 * Shows a modal dialog while `open` is true.
 *
 * @param props - See {@link DialogProps}.
 * @returns The dialog element (in the DOM even when closed, but not displayed).
 * @remarks The dialog opens scrolled to its top. The browser moves the focus to its first
 *   focusable element; when that element is out of view from the top (content taller
 *   than the window), the focus goes to the dialog itself instead, so that the title
 *   stays in view and the keyboard scrolls the content. When the dialog closes, the focus
 *   goes back to the previously focused element.
 */
export function Dialog({ open, title, onClose, children, className }: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Read from an effect, so the latest callback is used without reopening the dialog.
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null || !open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    showDialogStart(dialog);

    const onCancel = (event: Event): void => {
      // The parent owns the open state: the browser must not close the dialog by itself.
      event.preventDefault();
      onCloseRef.current();
    };
    dialog.addEventListener('cancel', onCancel);

    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.close();
      previousFocus?.focus();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={className === undefined ? 'dialog' : `dialog ${className}`}
      aria-labelledby={titleId}
      // Never a Tab stop; lets every browser move the focus to the dialog by script.
      tabIndex={-1}
    >
      {open ? (
        <>
          <h2 id={titleId} className="dialog__title">
            {title}
          </h2>
          {children}
        </>
      ) : null}
    </dialog>
  );
}
