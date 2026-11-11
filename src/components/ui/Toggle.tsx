/**
 * Generic on/off switch of the interface ("Aperçu maquette"): a pill track with a thumb
 * and its label, announced as a switch with its state, with the disabled state and its
 * reason. Exposes `Toggle` and its props. It holds no setting of the editor: callers pass
 * `checked` and `onChange`.
 */
import { useId } from 'react';

import type { LabelVisibility } from './Button';
import { Tooltip, type TooltipPlacement } from './Tooltip';
import './toggle.css';

/**
 * When the label of a switch is shown: as for a button (see `LabelVisibility`), or only
 * on windows of 1440px and more, the width of the reference layout, for a bar that
 * labelled buttons fill below it.
 */
export type ToggleLabelVisibility = LabelVisibility | 'reference-only';

/** Props of {@link Toggle}. */
export interface ToggleProps {
  /** Name of the setting in French: text of the switch and its accessible name. */
  readonly label: string;
  /** Whether the setting is on (`aria-checked`). */
  readonly checked: boolean;
  /**
   * Called with the state asked for when the switch is clicked, or activated with Space
   * or Enter. Not called while disabled.
   */
  readonly onChange: (checked: boolean) => void;
  /**
   * When the label is shown; always by default. Hidden, the label stays the accessible
   * name and is shown in the tooltip.
   */
  readonly labelVisibility?: ToggleLabelVisibility;
  /**
   * Disables the switch. It stays focusable (`aria-disabled`) so that keyboard users can
   * reach it and read why it is disabled, but activating it does nothing.
   */
  readonly disabled?: boolean;
  /** Why the switch is disabled, in French; shown in the tooltip while disabled. */
  readonly disabledReason?: string;
  /** Side of the switch where the tooltip appears; below by default. */
  readonly tooltipPlacement?: TooltipPlacement;
}

/**
 * Renders a 32px switch with its rest, hover, keyboard focus, pressed, on and disabled
 * states. On, the track takes the accent color and the thumb moves to the right, so the
 * state never relies on color alone; assistive technologies announce it from
 * `role="switch"` and `aria-checked`. Hovered or pressed, the track follows the hover
 * and pressed colors of the accent (on) or the thumb lights up (off). It has no loading
 * state: flipping it is instantaneous for the interface, whatever the caller then does.
 *
 * @param props - See {@link ToggleProps}.
 * @returns The switch, wrapped in its tooltip when it may have something to show.
 */
export function Toggle({
  label,
  checked,
  onChange,
  labelVisibility = 'visible',
  disabled = false,
  disabledReason,
  tooltipPlacement,
}: ToggleProps) {
  const tooltipId = useId();

  const tooltipParts: string[] = [];
  if (labelVisibility !== 'visible') tooltipParts.push(label);
  if (disabled && disabledReason !== undefined) tooltipParts.push(disabledReason);
  const tooltipShown = tooltipParts.length > 0;
  // The wrapper exists whenever a tooltip may appear, so that disabling the switch does
  // not replace its element (and lose its focus).
  const tooltipWrapped = labelVisibility !== 'visible' || disabledReason !== undefined;

  const toggle = (
    <button
      type="button"
      role="switch"
      className={`toggle toggle--label-${labelVisibility}`}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-describedby={tooltipShown ? tooltipId : undefined}
      onClick={() => {
        // aria-disabled keeps the switch focusable, so the click is stopped here.
        if (!disabled) onChange(!checked);
      }}
    >
      <span className="toggle__label">{label}</span>
      <span className="toggle__track" aria-hidden="true">
        <span className="toggle__thumb" />
      </span>
    </button>
  );

  if (!tooltipWrapped) return toggle;
  return (
    <Tooltip
      id={tooltipId}
      content={tooltipParts.join(' · ')}
      enabled={tooltipShown}
      placement={tooltipPlacement}
    >
      {toggle}
    </Tooltip>
  );
}
