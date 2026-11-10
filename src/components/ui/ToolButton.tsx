/**
 * Square toggle button of the tool column: icon only, pressed state for the selected
 * tool, name and shortcut in a tooltip on its right. Exposes `ToolButton`.
 * It does not decide which tool is selected; the parent passes `pressed`.
 */
import { useId, type KeyboardEvent, type Ref } from 'react';

import { Icon, type IconName } from './Icon';
import { Tooltip } from './Tooltip';
import './tool-button.css';

/** Props of {@link ToolButton}. */
export interface ToolButtonProps {
  /** Name of the tool in French; accessible name and tooltip text. */
  readonly label: string;
  /** Icon of the tool. */
  readonly icon: IconName;
  /** Keyboard shortcut of the tool, shown in the tooltip, for example "A". */
  readonly shortcut?: string;
  /** Whether this tool is the selected one (`aria-pressed`). */
  readonly pressed: boolean;
  /** Called when the button is clicked or activated with Enter or Space, unless disabled. */
  readonly onSelect: () => void;
  /**
   * Disables the tool (during step playback, for instance). The button stays focusable
   * (`aria-disabled`) so that the reason can be read in its tooltip.
   */
  readonly disabled?: boolean;
  /** Why the tool is disabled, in French; shown in the tooltip. */
  readonly disabledReason?: string;
  /**
   * Tab stop of the button: 0 for the one tab stop of the tool column, -1 for the
   * others, reached with the arrow keys (roving tabindex, managed by the parent).
   */
  readonly tabIndex?: 0 | -1;
  /** Key handler of the parent, for the arrow-key navigation of the column. */
  readonly onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  /** Reference to the button, so that the parent can move the focus to it. */
  readonly ref?: Ref<HTMLButtonElement>;
}

/**
 * Renders a 40px tool button with its rest, hover, keyboard focus, pressed and selected
 * states. The selected tool shows a tinted fill, an accent icon and an accent bar on the
 * left, so selection never relies on color alone.
 *
 * @param props - See {@link ToolButtonProps}.
 * @returns The button with its tooltip.
 */
export function ToolButton({
  label,
  icon,
  shortcut,
  pressed,
  onSelect,
  disabled = false,
  disabledReason,
  tabIndex,
  onKeyDown,
  ref,
}: ToolButtonProps) {
  const tooltipId = useId();
  const tooltipText =
    disabled && disabledReason !== undefined ? `${label} · ${disabledReason}` : label;
  return (
    <Tooltip id={tooltipId} content={tooltipText} shortcut={shortcut} placement="right">
      <button
        ref={ref}
        type="button"
        className="tool-button"
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        aria-describedby={tooltipId}
        aria-keyshortcuts={shortcut}
        tabIndex={tabIndex}
        onClick={() => {
          if (!disabled) onSelect();
        }}
        onKeyDown={onKeyDown}
      >
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}
