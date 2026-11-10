/**
 * Form fields with a visible label above, help and error text below, the error also
 * announced as text with an icon. Exposes `TextField` and `NumberField`.
 * Validation rules belong to the caller: these fields only display the `error` they get.
 */
import { useId, type KeyboardEvent, type ReactNode } from 'react';

import { Icon } from './Icon';
import './field.css';

/** Props shared by every field. */
interface FieldBaseProps {
  /** Visible label in French. */
  readonly label: string;
  /** Help text under the field, in French. */
  readonly help?: ReactNode;
  /** Error message in French; when set, the field is marked invalid and the message shown. */
  readonly error?: string;
  /** Extra class on the field wrapper, for layout by the parent. */
  readonly className?: string;
}

/** Ids and state the label/help/error frame gives to its input. */
interface FieldControl {
  readonly id: string;
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
}

/** Props of the internal frame shared by the fields. */
interface FieldFrameProps extends FieldBaseProps {
  /** Renders the input, wired to the label, help and error. */
  readonly renderControl: (control: FieldControl) => ReactNode;
}

/** Lays out the label, the input, then the help and the error of a field. */
function FieldFrame({ label, help, error, className, renderControl }: FieldFrameProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy =
    [help === undefined ? null : helpId, error === undefined ? null : errorId]
      .filter((value) => value !== null)
      .join(' ') || undefined;

  return (
    <div className={className === undefined ? 'field' : `field ${className}`}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {renderControl({ id, describedBy, invalid: error !== undefined })}
      {help === undefined ? null : (
        <p id={helpId} className="field__help">
          {help}
        </p>
      )}
      {error === undefined ? null : (
        <p id={errorId} className="field__error">
          <Icon name="error" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** Props of {@link TextField}. */
export interface TextFieldProps extends FieldBaseProps {
  /** Current text of the field (controlled). */
  readonly value: string;
  /** Called with the new text on each keystroke. */
  readonly onChange: (value: string) => void;
  /** Called when the field loses the focus, to validate and commit the text. */
  readonly onCommit?: () => void;
  /** Uses the monospace font, for codes such as "#8F6A4B". */
  readonly monospace?: boolean;
  /** Longest accepted text, in characters. */
  readonly maxLength?: number;
}

/**
 * Renders a single-line text field. Enter commits the text like leaving the field.
 *
 * @param props - See {@link TextFieldProps}.
 * @returns The labelled field.
 */
export function TextField({
  value,
  onChange,
  onCommit,
  monospace = false,
  maxLength,
  ...frame
}: TextFieldProps) {
  return (
    <FieldFrame
      {...frame}
      renderControl={({ id, describedBy, invalid }) => (
        <input
          id={id}
          type="text"
          className={monospace ? 'field__input field__input--mono' : 'field__input'}
          value={value}
          maxLength={maxLength}
          spellCheck={false}
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onBlur={onCommit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onCommit?.();
            }
          }}
        />
      )}
    />
  );
}

/** Step of the arrow keys with Shift held, for big jumps in a number field. */
const LARGE_STEP = 10;

/** Props of {@link NumberField}. */
export interface NumberFieldProps extends FieldBaseProps {
  /**
   * Current text of the field (controlled). Kept as text so that empty, decimal or
   * out-of-range input can be shown and explained instead of silently corrected.
   */
  readonly value: string;
  /**
   * Called with the new text on each change.
   *
   * @param value - Text of the field; empty when the browser could not read a number.
   * @param unreadable - `true` when the browser holds input that is not a number.
   */
  readonly onChange: (value: string, unreadable: boolean) => void;
  /** Smallest value the arrow keys reach. */
  readonly min: number;
  /** Largest value the arrow keys reach. */
  readonly max: number;
}

/**
 * Renders an integer field. Up and Down change the value by 1, by 10 with Shift, within
 * `min` and `max`; typing is free and checked by the caller.
 *
 * @param props - See {@link NumberFieldProps}.
 * @returns The labelled field.
 */
export function NumberField({ value, onChange, min, max, ...frame }: NumberFieldProps) {
  const stepBy = (event: KeyboardEvent<HTMLInputElement>): void => {
    const direction = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    const current = Number.parseInt(value, 10);
    const base = Number.isNaN(current) ? min : current;
    const step = event.shiftKey ? LARGE_STEP : 1;
    const next = Math.min(max, Math.max(min, base + direction * step));
    onChange(String(next), false);
  };

  return (
    <FieldFrame
      {...frame}
      renderControl={({ id, describedBy, invalid }) => (
        <input
          id={id}
          type="number"
          inputMode="numeric"
          className="field__input field__input--mono"
          value={value}
          min={min}
          max={max}
          step={1}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(event) => {
            onChange(event.target.value, event.target.validity.badInput);
          }}
          onKeyDown={stepBy}
        />
      )}
    />
  );
}
