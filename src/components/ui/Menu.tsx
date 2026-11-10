/**
 * Menu button: a `Button` that opens a list of actions (for instance Exporter ▾ with
 * ".glb avec étapes" and ".vox"). Exposes `MenuButton` and the `MenuItem` type.
 * Keyboard: Enter, Space or Down open it on the first item, arrows move, Enter runs,
 * Escape or Tab closes it and the focus returns to the button.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { Button, type ButtonProps } from './Button';
import './menu.css';

/** One action of a menu. */
export interface MenuItem {
  /** Stable identifier of the item, unique in its menu. */
  readonly id: string;
  /** Text of the item in French. */
  readonly label: string;
  /** Action run when the item is chosen; the menu closes first. */
  readonly onSelect: () => void;
}

/** Props of {@link MenuButton}. */
export interface MenuButtonProps extends Pick<
  ButtonProps,
  | 'label'
  | 'icon'
  | 'variant'
  | 'labelVisibility'
  | 'shortcut'
  | 'tooltipPlacement'
  | 'disabled'
  | 'disabledReason'
  | 'loading'
> {
  /** Actions of the menu, in display order. At least one when the button is enabled. */
  readonly items: readonly MenuItem[];
  /** Horizontal alignment of the list under the button; left edges aligned by default. */
  readonly align?: 'start' | 'end';
}

/**
 * Renders a button with a chevron that opens a menu of actions under it.
 *
 * @param props - See {@link MenuButtonProps}.
 * @returns The button and, while open, its menu.
 * @remarks Clicking outside the menu closes it. A disabled or loading button never opens.
 */
export function MenuButton({ items, align = 'start', ...buttonProps }: MenuButtonProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const usable = buttonProps.disabled !== true && buttonProps.loading !== true;

  useEffect(() => {
    if (open) itemRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePress = (event: PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
    };
  }, [open]);

  const openAt = (index: number): void => {
    if (!usable || items.length === 0) return;
    setActiveIndex(index);
    setOpen(true);
  };

  const close = (returnFocus: boolean): void => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  const choose = (item: MenuItem): void => {
    close(true);
    item.onSelect();
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLSpanElement>): void => {
    if (open || event.target !== buttonRef.current) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openAt(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openAt(items.length - 1);
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = items.length - 1;
    const moves: Partial<Record<string, number>> = {
      ArrowDown: activeIndex === last ? 0 : activeIndex + 1,
      ArrowUp: activeIndex === 0 ? last : activeIndex - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActiveIndex(next);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  return (
    <span ref={rootRef} className="menu" onKeyDown={onTriggerKeyDown}>
      <Button
        {...buttonProps}
        ref={buttonRef}
        trailingIcon="chevronDown"
        opensMenu
        expanded={open}
        controls={open ? menuId : undefined}
        onClick={() => {
          if (open) close(false);
          else openAt(0);
        }}
      />
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={buttonProps.label}
          className={`menu__list menu__list--${align}`}
          onKeyDown={onMenuKeyDown}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitem"
              className="menu__item"
              tabIndex={index === activeIndex ? 0 : -1}
              onClick={() => {
                choose(item);
              }}
              onPointerEnter={() => {
                setActiveIndex(index);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
