/**
 * Generic button of the interface, in the four variants of the design (primary,
 * secondary, ghost, danger), with an optional icon, a tooltip for its shortcut and the
 * disabled and loading states. Exposes `Button` and its props. It knows no action of the
 * editor: callers pass `onClick`.
 */
import { useId, type MouseEvent, type Ref } from 'react';

import { Icon, type IconName } from './Icon';
import { Tooltip, type TooltipPlacement } from './Tooltip';
import './button.css';

/**
 * Look of a button: `primary` is filled with the accent color, `secondary` has a strong
 * border, `ghost` has no border, `danger` has the border and text of the danger color.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

/**
 * When the label is shown: always, never (icon only, the label becomes the accessible
 * name and the tooltip), only on windows of 1280px and more (top bar rule), or only on
 * windows of 1600px and more, for a button that gives its room in the top bar to the
 * label of the preview switch at the 1440px of the reference layout.
 */
export type LabelVisibility = 'visible' | 'hidden' | 'wide-only' | 'widest-only';

/** Props of {@link Button}. */
export interface ButtonProps {
  /** Text of the button in French; also its accessible name when the label is hidden. */
  readonly label: string;
  /** Icon drawn before the label. Required in practice when the label is hidden. */
  readonly icon?: IconName;
  /** Icon drawn after the label, for instance the chevron of a menu button. */
  readonly trailingIcon?: IconName;
  /** Look of the button; `secondary` by default. */
  readonly variant?: ButtonVariant;
  /** When the label is visible; `visible` by default. */
  readonly labelVisibility?: LabelVisibility;
  /** Keyboard shortcut shown in the tooltip, for example "Ctrl+Z". */
  readonly shortcut?: string;
  /** Side of the button where the tooltip appears; below by default. */
  readonly tooltipPlacement?: TooltipPlacement;
  /**
   * Disables the button. It stays focusable (`aria-disabled`) so that keyboard users can
   * reach it and read why it is disabled, but clicks do nothing.
   */
  readonly disabled?: boolean;
  /** Why the button is disabled, in French; shown in the tooltip. */
  readonly disabledReason?: string;
  /**
   * Shows the loading state: spinner in place of the icon, label kept, clicks ignored.
   * Use it while the action of the button runs (export, capture).
   */
  readonly loading?: boolean;
  /** Form role of the button; `button` by default. */
  readonly type?: 'button' | 'submit';
  /** Action of the button; not called while disabled or loading. */
  readonly onClick?: () => void;
  /** Extra class for layout by the parent. */
  readonly className?: string;
  /** Marks the button as the trigger of a menu (`aria-haspopup="menu"`). */
  readonly opensMenu?: boolean;
  /** Whether the menu the button opens is open; only with `opensMenu`. */
  readonly expanded?: boolean;
  /** Id of the element the button controls (the menu it opens). */
  readonly controls?: string;
  /** Reference to the button element, to move the focus back to it. */
  readonly ref?: Ref<HTMLButtonElement>;
}

/**
 * Renders a 32px button of the chrome with all its states: rest, hover, keyboard focus,
 * pressed, disabled (with the reason in the tooltip) and loading.
 *
 * @param props - See {@link ButtonProps}.
 * @returns The button, wrapped in its tooltip when it has something to show.
 */
export function Button({
  label,
  icon,
  trailingIcon,
  variant = 'secondary',
  labelVisibility = 'visible',
  shortcut,
  tooltipPlacement,
  disabled = false,
  disabledReason,
  loading = false,
  type = 'button',
  onClick,
  className,
  opensMenu = false,
  expanded,
  controls,
  ref,
}: ButtonProps) {
  const tooltipId = useId();
  const inactive = disabled || loading;

  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (inactive) {
      // aria-disabled keeps the button focusable, so the click must be stopped here,
      // including the form submission of a submit button.
      event.preventDefault();
      return;
    }
    onClick?.();
  };

  const tooltipParts: string[] = [];
  if (labelVisibility !== 'visible' || shortcut !== undefined) tooltipParts.push(label);
  if (disabled && disabledReason !== undefined) tooltipParts.push(disabledReason);
  const tooltipShown = tooltipParts.length > 0;
  // The wrapper exists whenever a tooltip may appear, so that toggling `disabled` does not
  // replace the button element (and lose its focus).
  const tooltipWrapped =
    labelVisibility !== 'visible' ||
    shortcut !== undefined ||
    disabledReason !== undefined;

  const classes = ['button', `button--${variant}`, `button--label-${labelVisibility}`];
  if (icon === undefined && !loading) classes.push('button--text-only');
  if (className !== undefined) classes.push(className);

  const button = (
    <button
      ref={ref}
      type={type}
      className={classes.join(' ')}
      aria-disabled={inactive || undefined}
      aria-busy={loading || undefined}
      aria-label={loading ? `${label} en cours` : undefined}
      aria-describedby={tooltipShown ? tooltipId : undefined}
      aria-haspopup={opensMenu ? 'menu' : undefined}
      aria-expanded={opensMenu ? expanded === true : undefined}
      aria-controls={controls}
      onClick={handleClick}
    >
      {loading ? (
        <Icon name="spinner" className="icon--spin" />
      ) : icon === undefined ? null : (
        <Icon name={icon} />
      )}
      <span className="button__label">{label}</span>
      {trailingIcon === undefined ? null : <Icon name={trailingIcon} />}
    </button>
  );

  if (!tooltipWrapped) return button;
  return (
    <Tooltip
      id={tooltipId}
      content={tooltipParts.join(' · ')}
      enabled={tooltipShown}
      shortcut={shortcut}
      placement={tooltipPlacement}
    >
      {button}
    </Tooltip>
  );
}
