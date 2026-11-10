/**
 * Compact drop-down list of the chrome: a native `<select>` styled like the other 32px
 * controls, with a chevron and a label that may be hidden in dense bars. Exposes
 * `Select`, `SelectOption` and their props. The meaning of the values belongs to the
 * caller; this component only shows and reports the choice.
 */
import { useId } from 'react';

import { Icon } from './Icon';
import './select.css';

/** One choice of a {@link Select}. */
export interface SelectOption {
  /** Value reported by `onChange`; unique within the list. */
  readonly value: string;
  /** Text of the choice, in French. */
  readonly label: string;
}

/** Props of {@link Select}. */
export interface SelectProps {
  /** Name of the list in French; its accessible name, also shown when `labelHidden` is not set. */
  readonly label: string;
  /** Keeps the label for screen readers only, for bars where the choices speak for themselves. */
  readonly labelHidden?: boolean;
  /** Choices, in display order. */
  readonly options: readonly SelectOption[];
  /** Value of the selected choice; must be one of `options`. */
  readonly value: string;
  /** Called with the value of the choice the user picked. */
  readonly onChange: (value: string) => void;
  /** Extra class on the wrapper, for layout by the parent. */
  readonly className?: string;
}

/**
 * Renders a labelled native drop-down list: keyboard and screen reader behavior come
 * from the browser (arrows, type-ahead, Alt+Down to open).
 *
 * @param props - See {@link SelectProps}.
 * @returns The label and the list.
 */
export function Select({
  label,
  labelHidden = false,
  options,
  value,
  onChange,
  className,
}: SelectProps) {
  const id = useId();
  return (
    <div className={className === undefined ? 'select' : `select ${className}`}>
      <label className={labelHidden ? 'visually-hidden' : 'select__label'} htmlFor={id}>
        {label}
      </label>
      <span className="select__frame">
        <select
          id={id}
          className="select__input"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon name="chevronDown" className="select__chevron" />
      </span>
    </div>
  );
}
