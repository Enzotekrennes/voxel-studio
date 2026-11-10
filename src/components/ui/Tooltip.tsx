/**
 * Tooltip shown next to a control: its name, its keyboard shortcut, or why it is
 * disabled. Exposes the `Tooltip` component. It appears after a short hover delay, at
 * once on keyboard focus, and Escape hides it. It holds no action of its own.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { hasKeyboardFocus } from './focus';
import './tooltip.css';

/** Hover time before the tooltip appears, so that sweeping the mouse over a bar stays quiet. */
const HOVER_DELAY_MS = 500;

/** Side of the control where the tooltip appears. */
export type TooltipPlacement = 'bottom' | 'bottom-end' | 'right' | 'top';

/** Props of {@link Tooltip}. */
export interface TooltipProps {
  /**
   * Id of the tooltip element. The control inside must reference it with
   * `aria-describedby` so that screen readers read the tooltip with the control.
   */
  readonly id: string;
  /** Main text of the tooltip. */
  readonly content: ReactNode;
  /** Keyboard shortcut shown after the text in monospace, for example "Ctrl+Z". */
  readonly shortcut?: string;
  /** Side of the control where the tooltip appears; below by default. */
  readonly placement?: TooltipPlacement;
  /** Whether the tooltip may appear; `true` by default. When `false` it stays hidden. */
  readonly enabled?: boolean;
  /** The control the tooltip describes. */
  readonly children: ReactNode;
}

/**
 * Wraps a control and shows a tooltip beside it on hover (after 500 ms) and on keyboard
 * focus. The tooltip element is always in the DOM, hidden when inactive, so that
 * `aria-describedby` keeps working.
 *
 * @param props - See {@link TooltipProps}.
 * @returns The control with its tooltip.
 */
export function Tooltip({
  id,
  content,
  shortcut,
  placement = 'bottom',
  enabled = true,
  children,
}: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const hoverTimer = useRef<number | null>(null);

  const cancelHover = (): void => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };

  useEffect(() => cancelHover, []);

  return (
    <span
      className="tooltip-anchor"
      onPointerEnter={() => {
        cancelHover();
        hoverTimer.current = window.setTimeout(() => {
          setVisible(true);
        }, HOVER_DELAY_MS);
      }}
      onPointerLeave={() => {
        cancelHover();
        setVisible(false);
      }}
      onFocus={(event) => {
        if (hasKeyboardFocus(event.target)) setVisible(true);
      }}
      onBlur={() => {
        setVisible(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && visible) setVisible(false);
      }}
      onPointerDown={() => {
        cancelHover();
        setVisible(false);
      }}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        className={`tooltip tooltip--${placement}`}
        data-visible={enabled && visible}
      >
        {content}
        {shortcut === undefined ? null : (
          <>
            {' '}
            <kbd className="tooltip__shortcut">{shortcut}</kbd>
          </>
        )}
      </span>
    </span>
  );
}
