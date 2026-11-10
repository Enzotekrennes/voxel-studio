/**
 * Modal dialog built on the native `<dialog>` element: title, body, actions on the right.
 * Exposes `Dialog`. The browser traps the focus and dims the page; this component adds
 * Escape-as-cancel and gives the focus back to the element that had it before opening.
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
 * Shows a modal dialog while `open` is true.
 *
 * @param props - See {@link DialogProps}.
 * @returns The dialog element (in the DOM even when closed, but not displayed).
 * @remarks When it opens, the browser moves the focus to the first focusable element of
 *   the dialog; when it closes, the focus goes back to the previously focused element.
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
