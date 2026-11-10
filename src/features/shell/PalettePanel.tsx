/**
 * Palette panel on the right of the viewport: the 255 colors of the scene in a 16 × 16
 * grid (`.vox` index order), the active color, and the editor of the active color
 * (native color picker and hex code). Exposes `PalettePanel`.
 * Choosing a color writes the active color of the editing store; editing a color writes
 * the scene palette and asks the parent to redraw the voxels.
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

import { TextField, hasKeyboardFocus } from '../../components/ui';
import { editingStore, useEditingStore } from '../editing';
import { PALETTE_COLOR_COUNT, type Palette, type RgbaColor } from '../scene';

import { colorToHex, parseHexColor } from './palette-color';

/** Swatches per row: 16 × 16 is the layout of the `.vox` palette (design.md). */
const COLUMNS = 16;

/** Props of {@link PalettePanel}. */
export interface PalettePanelProps {
  /** Palette of the scene being edited; the panel writes edited colors into it. */
  readonly palette: Palette;
  /**
   * Called after a palette color changed, so that the voxels are drawn again with it
   * (colors are baked into the meshes). May be called many times per second while the
   * color picker is dragged.
   */
  readonly onColorEdited: () => void;
}

/** Color indexes of the grid rows: 1 to 16, 17 to 32, … 241 to 255. */
const ROWS: readonly (readonly number[])[] = Array.from(
  { length: Math.ceil(PALETTE_COLOR_COUNT / COLUMNS) },
  (_, row) =>
    Array.from({ length: COLUMNS }, (__, column) => row * COLUMNS + column + 1).filter(
      (index) => index <= PALETTE_COLOR_COUNT,
    ),
);

/**
 * Where a key moves the focus in the swatch grid.
 *
 * @param key - `KeyboardEvent.key`.
 * @param ctrl - Whether Ctrl or Command is held (Ctrl+Home, Ctrl+End).
 * @param current - Focused color index, 1 to 255.
 * @returns The color index to focus, or `null` when the key does not move the focus.
 *   Moves stop at the edges of the grid instead of wrapping.
 */
function nextSwatch(key: string, ctrl: boolean, current: number): number | null {
  const column = (current - 1) % COLUMNS;
  const rowStart = current - column;
  const clamp = (index: number): number =>
    Math.min(PALETTE_COLOR_COUNT, Math.max(1, index));
  switch (key) {
    case 'ArrowRight':
      return column === COLUMNS - 1 ? current : clamp(current + 1);
    case 'ArrowLeft':
      return column === 0 ? current : current - 1;
    case 'ArrowDown':
      return current + COLUMNS <= PALETTE_COLOR_COUNT ? current + COLUMNS : current;
    case 'ArrowUp':
      return current - COLUMNS >= 1 ? current - COLUMNS : current;
    case 'Home':
      return ctrl ? 1 : rowStart;
    case 'End':
      return ctrl ? PALETTE_COLOR_COUNT : clamp(rowStart + COLUMNS - 1);
    default:
      return null;
  }
}

/** Reads a palette color as its hex code. */
function hexOf(palette: Palette, index: number): string {
  return colorToHex(palette.getColor(index));
}

/** Position of the swatch tooltip over a cell, as CSS variables read by the stylesheet. */
function tooltipPosition(index: number): CSSProperties {
  // CSSProperties has no index signature for custom properties; the keys are valid CSS.
  return {
    '--swatch-column': (index - 1) % COLUMNS,
    '--swatch-row': Math.floor((index - 1) / COLUMNS),
  } as CSSProperties;
}

/**
 * Renders the palette panel. The grid is a single tab stop: arrows move, Home and End go
 * to the row ends (with Ctrl, to the first and last color), Enter or Space choose; a
 * click chooses directly. The active swatch has a light-and-dark double ring and
 * `aria-selected`; hovering or keyboard focus shows "Couleur 42 · #8F6A4B".
 *
 * @param props - See {@link PalettePanelProps}.
 * @returns The `<aside>` landmark of the palette.
 */
export function PalettePanel({ palette, onColorEdited }: PalettePanelProps) {
  const activeColor = useEditingStore((state) => state.activeColor);
  const [, setPaletteVersion] = useState(0);
  const [focusIndex, setFocusIndex] = useState(activeColor);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [keyboardInGrid, setKeyboardInGrid] = useState(false);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [hexError, setHexError] = useState<string | undefined>(undefined);
  const cells = useRef<(HTMLDivElement | null)[]>([]);

  // The active color can also change from outside (shortcut, eyedropper): the roving
  // focus and the hex draft follow it.
  const [shownActive, setShownActive] = useState(activeColor);
  if (shownActive !== activeColor) {
    setShownActive(activeColor);
    setFocusIndex(activeColor);
    setHexDraft(null);
    setHexError(undefined);
  }

  const activeHex = hexOf(palette, activeColor);

  const editActiveColor = (color: RgbaColor): void => {
    palette.setColor(activeColor, color);
    setPaletteVersion((version) => version + 1);
    onColorEdited();
  };

  const commitHex = (): void => {
    if (hexDraft === null) return;
    const color = parseHexColor(hexDraft);
    if (color === null) {
      setHexError('Format attendu : #RRGGBB, par exemple #8F6A4B.');
      return;
    }
    setHexError(undefined);
    setHexDraft(null);
    editActiveColor(color);
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      editingStore.getState().setActiveColor(focusIndex);
      return;
    }
    const next = nextSwatch(event.key, event.ctrlKey || event.metaKey, focusIndex);
    if (next === null) return;
    event.preventDefault();
    setFocusIndex(next);
    cells.current[next]?.focus();
  };

  const labelledIndex = hoverIndex ?? (keyboardInGrid ? focusIndex : null);

  return (
    <aside className="palette" aria-labelledby="palette-title">
      <h2 id="palette-title" className="palette__title">
        Palette
      </h2>

      <div className="palette__grid-frame">
        <div
          role="grid"
          aria-label="Couleurs de la palette"
          aria-rowcount={ROWS.length}
          aria-colcount={COLUMNS}
          className="palette__grid"
          onKeyDown={onGridKeyDown}
          onFocus={(event) => {
            setKeyboardInGrid(hasKeyboardFocus(event.target));
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setKeyboardInGrid(false);
          }}
          onPointerLeave={() => {
            setHoverIndex(null);
          }}
        >
          {ROWS.map((row, rowIndex) => (
            <div
              role="row"
              key={row[0]}
              aria-rowindex={rowIndex + 1}
              className="palette__row"
            >
              {row.map((index) => {
                const hex = hexOf(palette, index);
                return (
                  <div
                    key={index}
                    ref={(element) => {
                      cells.current[index] = element;
                    }}
                    role="gridcell"
                    aria-colindex={((index - 1) % COLUMNS) + 1}
                    aria-selected={index === activeColor}
                    aria-label={`Couleur ${String(index)}, ${hex}`}
                    tabIndex={index === focusIndex ? 0 : -1}
                    className="palette__swatch"
                    // The swatch shows palette data, not a design value: no token applies.
                    style={{ backgroundColor: hex }}
                    onClick={() => {
                      setFocusIndex(index);
                      editingStore.getState().setActiveColor(index);
                    }}
                    onPointerEnter={() => {
                      setHoverIndex(index);
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
        {labelledIndex === null ? null : (
          <span
            className="palette__tooltip"
            style={tooltipPosition(labelledIndex)}
            aria-hidden="true"
          >
            Couleur {labelledIndex} ·{' '}
            <span className="palette__mono">{hexOf(palette, labelledIndex)}</span>
          </span>
        )}
      </div>

      <section className="palette__active" aria-label="Couleur active">
        <div className="palette__active-row">
          <span
            className="palette__preview"
            // Palette data, not a design value.
            style={{ backgroundColor: activeHex }}
          />
          <div className="palette__active-text">
            <p className="palette__active-name">Couleur {activeColor}</p>
            <p className="palette__mono palette__active-hex">{activeHex}</p>
          </div>
          <label className="palette__picker">
            <input
              type="color"
              className="palette__picker-input"
              value={activeHex.toLowerCase()}
              onChange={(event) => {
                const color = parseHexColor(event.target.value);
                if (color !== null) editActiveColor(color);
              }}
            />
            <span>Modifier</span>
            <span className="visually-hidden"> la couleur {activeColor}</span>
          </label>
        </div>
        <TextField
          label="Code hexadécimal"
          monospace
          maxLength={7}
          value={hexDraft ?? activeHex}
          error={hexError}
          onChange={(value) => {
            setHexDraft(value);
            setHexError(undefined);
          }}
          onCommit={commitHex}
        />
      </section>
    </aside>
  );
}
