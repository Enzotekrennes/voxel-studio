/**
 * Renders the messages shown with `toast.*`: a stack at the bottom right of its
 * positioned parent, each with status icon, text, optional action and a Close button.
 * Exposes `ToastRegion`, mounted once by the editor shell.
 */
import { useEffect, useRef, useState } from 'react';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { dismissToast, useToasts, type Toast, type ToastTone } from './toast';
import './toast.css';

/** Time a non-persistent message stays on screen while not hovered nor focused. */
const AUTO_DISMISS_MS = 4000;

/** Icon of each status: the status is never told by color alone. */
const TONE_ICONS: Readonly<Record<ToastTone, IconName>> = {
  info: 'info',
  success: 'success',
  warning: 'warning',
  error: 'error',
};

/** One message; counts down to its dismissal unless persistent, hovered or focused. */
function ToastItem({ toast }: { readonly toast: Toast }) {
  const [held, setHeld] = useState(false);
  const itemRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (toast.persistent || held) return;
    const timer = window.setTimeout(() => {
      dismissToast(toast.id);
    }, AUTO_DISMISS_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast.id, toast.persistent, held]);

  const release = (): void => {
    // Still held while the pointer is over it or the focus is inside it.
    const item = itemRef.current;
    if (item === null) return;
    setHeld(item.matches(':hover') || item.contains(document.activeElement));
  };

  return (
    <div
      ref={itemRef}
      className={`toast toast--${toast.tone}`}
      onPointerEnter={() => {
        setHeld(true);
      }}
      onPointerLeave={release}
      onFocus={() => {
        setHeld(true);
      }}
      onBlur={() => {
        // Wait for the focus to land on its next element before checking.
        window.setTimeout(release, 0);
      }}
    >
      <span className="toast__icon">
        <Icon name={TONE_ICONS[toast.tone]} />
      </span>
      <div className="toast__body">
        {/* Only the text is announced, not the names of the buttons around it. */}
        <p className="toast__message" role={toast.tone === 'error' ? 'alert' : 'status'}>
          {toast.message}
        </p>
        {toast.action === undefined ? null : (
          <Button
            label={toast.action.label}
            variant="secondary"
            className="toast__action"
            onClick={() => {
              toast.action?.onSelect();
              dismissToast(toast.id);
            }}
          />
        )}
      </div>
      <Button
        label="Fermer le message"
        icon="close"
        variant="ghost"
        labelVisibility="hidden"
        tooltipPlacement="top"
        onClick={() => {
          dismissToast(toast.id);
        }}
      />
    </div>
  );
}

/**
 * Shows the stack of messages. Place it inside a positioned element (the viewport area):
 * it sticks to the bottom right corner of that element.
 *
 * @returns The message region. Each message text carries `role="status"` (or `alert`
 *   for errors) so that screen readers read the text alone, without the button names.
 */
export function ToastRegion() {
  const toasts = useToasts();
  return (
    <section className="toast-region" aria-label="Messages">
      {toasts.map((shown) => (
        <ToastItem key={shown.id} toast={shown} />
      ))}
    </section>
  );
}
