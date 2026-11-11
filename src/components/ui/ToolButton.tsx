/**
 * Square toggle button of the tool column: icon only, pressed state for the selected
 * tool, name and shortcut in a tooltip on its right, an optional badge under the icon,
 * and an optional menu-button mode for a tool whose options open beside it (symmetry).
 * Exposes `ToolButton`. It does not decide which tool is selected nor render the menu;
 * the parent passes `pressed` and `popup`.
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
  /**
   * Short text drawn under the icon, for example the active axes "X Z". Decorative: the
   * same information must be in `label`, which is what assistive technologies read.
   */
  readonly badge?: string;
  /**
   * Makes the button open a menu instead of being a toggle: `aria-haspopup`,
   * `aria-expanded` and `aria-controls` replace `aria-pressed`, and `pressed` only drives
   * the selected look (some option of the menu is on).
   */
  readonly popup?: {
    /** Whether the menu is open. */
    readonly expanded: boolean;
    /** Id of the menu element while it is open. */
    readonly controls?: string;
  };
}

/**
 * Renders a 40px tool button with its rest, hover, keyboard focus, pressed and selected
 * states. The selected tool shows a tinted fill, an accent icon and an accent bar on the
 * left, so selection never relies on color alone. With a badge, the icon moves up to
 * leave room for it.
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
  badge,
  popup,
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
        aria-pressed={popup === undefined ? pressed : undefined}
        aria-haspopup={popup === undefined ? undefined : 'menu'}
        aria-expanded={popup?.expanded}
        aria-controls={popup?.controls}
        data-selected={pressed}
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
        {badge === undefined ? null : (
          <span className="tool-button__badge" aria-hidden="true">
            {badge}
          </span>
        )}
      </button>
    </Tooltip>
  );
}
