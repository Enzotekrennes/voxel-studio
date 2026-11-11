/**
 * Symmetry control of the tool column: a tool button that opens a menu of the three
 * mirror axes, each turned on or off on its own, with the active axes shown in a badge
 * under the icon and announced in text. Exposes `SymmetryControl` and `symmetryLabel`.
 * The setting itself lives in the editing store; the S shortcut that toggles the X axis
 * is run by the editing feature, not here.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { Icon, ToolButton } from '../../components/ui';
import {
  SYMMETRY_AXES,
  editingStore,
  useEditingStore,
  type SymmetryAxes,
  type SymmetryAxis,
} from '../editing';

/** Name of each axis in the menu, with the direction it mirrors, in French. */
const AXIS_LABELS: Readonly<Record<SymmetryAxis, string>> = {
  x: 'Axe X · gauche ↔ droite',
  y: 'Axe Y · haut ↔ bas',
  z: 'Axe Z · avant ↔ arrière',
};

/** Key that toggles each axis from anywhere in the editor (editing shortcuts). */
const AXIS_SHORTCUTS: Readonly<Partial<Record<SymmetryAxis, string>>> = { x: 'S' };

/**
 * Lists the active axes of a symmetry setting, in interface order.
 *
 * @param symmetry - Symmetry setting of the editing store.
 * @returns The active axes in upper case, for example `['X', 'Z']`; empty when off.
 */
function activeAxisNames(symmetry: SymmetryAxes): string[] {
  return SYMMETRY_AXES.filter((axis) => symmetry[axis]).map((axis) => axis.toUpperCase());
}

/**
 * Words the symmetry setting for the button name and the announcement.
 *
 * @param symmetry - Symmetry setting of the editing store.
 * @returns « Symétrie désactivée », « Symétrie : X » or « Symétrie : X, Z ».
 */
export function symmetryLabel(symmetry: SymmetryAxes): string {
  const axes = activeAxisNames(symmetry);
  return axes.length === 0 ? 'Symétrie désactivée' : `Symétrie : ${axes.join(', ')}`;
}

/** Props of {@link SymmetryControl}. */
export interface SymmetryControlProps {
  /** Receives the button element, so that the tool column can move the focus to it. */
  readonly buttonRef: (element: HTMLButtonElement | null) => void;
  /** Tab stop of the button, managed by the tool column (roving tabindex). */
  readonly tabIndex: 0 | -1;
  /** Key handler of the tool column, for Up and Down between its buttons. */
  readonly onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  /** Why the setting cannot be changed now (editing locked), or `undefined` when it can. */
  readonly disabledReason: string | undefined;
}

/**
 * Renders the symmetry button and, while open, its menu of axes on its right.
 *
 * Mouse: a click opens or closes the menu; a click on an axis turns it on or off and
 * keeps the menu open. Keyboard: Enter, Space or Right open the menu on the first axis;
 * Up, Down, Home and End move; Enter or Space toggle the axis; Escape or Left close it
 * and give the focus back to the button; Tab closes it.
 *
 * @param props - See {@link SymmetryControlProps}.
 * @returns The button, its menu and a hidden text that announces each change of axes.
 * @remarks Writes the symmetry setting of the application editing store. While editing
 *   is locked the button is disabled, like the S shortcut, and the menu closes.
 */
export function SymmetryControl({
  buttonRef: registerButton,
  tabIndex,
  onKeyDown,
  disabledReason,
}: SymmetryControlProps) {
  const symmetry = useEditingStore((state) => state.symmetry);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const disabled = disabledReason !== undefined;
  const menuOpen = open && !disabled;

  useEffect(() => {
    if (menuOpen) itemRefs.current[activeIndex]?.focus();
  }, [menuOpen, activeIndex]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsidePress = (event: PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
    };
  }, [menuOpen]);

  const openMenu = (): void => {
    if (disabled) return;
    setActiveIndex(0);
    setOpen(true);
  };

  const closeMenu = (returnFocus: boolean): void => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowRight' && !menuOpen) {
      event.preventDefault();
      openMenu();
      return;
    }
    onKeyDown(event);
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = SYMMETRY_AXES.length - 1;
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
    } else if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      event.preventDefault();
      // The tooltip of the button would otherwise take this Escape too.
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      closeMenu(false);
    }
  };

  const label = symmetryLabel(symmetry);
  // Thin spaces: « X Y Z » must fit under the icon of a 40px button.
  const badge = activeAxisNames(symmetry).join('\u2009');

  return (
    <div ref={rootRef} className="symmetry">
      <ToolButton
        ref={(element) => {
          buttonRef.current = element;
          registerButton(element);
        }}
        label={label}
        icon="symmetry"
        shortcut="S"
        pressed={badge !== ''}
        badge={badge === '' ? undefined : badge}
        disabled={disabled}
        disabledReason={disabledReason}
        tabIndex={tabIndex}
        popup={{ expanded: menuOpen, controls: menuOpen ? menuId : undefined }}
        onSelect={() => {
          if (menuOpen) closeMenu(false);
          else openMenu();
        }}
        onKeyDown={onButtonKeyDown}
      />
      {menuOpen ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Axes de symétrie"
          className="symmetry__menu"
          onKeyDown={onMenuKeyDown}
        >
          {SYMMETRY_AXES.map((axis, index) => (
            <button
              key={axis}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitemcheckbox"
              aria-checked={symmetry[axis]}
              aria-keyshortcuts={AXIS_SHORTCUTS[axis]}
              className="symmetry__item"
              tabIndex={index === activeIndex ? 0 : -1}
              onClick={() => {
                setActiveIndex(index);
                editingStore.getState().toggleSymmetryAxis(axis);
              }}
              onPointerEnter={() => {
                setActiveIndex(index);
              }}
            >
              <span className="symmetry__check">
                {symmetry[axis] ? <Icon name="check" /> : null}
              </span>
              <span className="symmetry__label">{AXIS_LABELS[axis]}</span>
              {AXIS_SHORTCUTS[axis] === undefined ? null : (
                <kbd className="symmetry__shortcut">{AXIS_SHORTCUTS[axis]}</kbd>
              )}
            </button>
          ))}
        </div>
      ) : null}
      <p className="visually-hidden" aria-live="polite">
        {label}
      </p>
    </div>
  );
}
