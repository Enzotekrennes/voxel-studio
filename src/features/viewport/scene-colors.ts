/**
 * Colors of the 3D scene, read from the `--scene-*` design tokens so the 3D look and the
 * interface share one source (`src/styles/tokens.css`).
 * Exposes `readSceneColors` and the `SceneColors` it returns.
 */

/** Colors used by the editing view, each as a `#rrggbb` string. */
export interface SceneColors {
  /** Center of the radial backdrop behind the table. */
  readonly backdropCenter: string;
  /** Edge of the radial backdrop. */
  readonly backdropEdge: string;
  /** Table top. */
  readonly table: string;
  /** Band of the table that marks the footprint of the grid. */
  readonly tableFootprint: string;
  /** Thin grid lines. */
  readonly gridMinor: string;
  /** Major grid lines. */
  readonly gridMajor: string;
  /** X axis line. */
  readonly axisX: string;
  /** Y (height) axis line. */
  readonly axisY: string;
  /** Z axis line. */
  readonly axisZ: string;
  /** Tint of the key light. */
  readonly lightKey: string;
  /** Sky tint of the hemisphere fill light. */
  readonly lightSky: string;
  /** Ground tint of the hemisphere fill light. */
  readonly lightGround: string;
  /** Inner (light) line of the double outline of the hover cursor. */
  readonly cursorInner: string;
  /** Outer (dark) line of the double outline of the hover cursor. */
  readonly cursorOuter: string;
  /** Outline of the hover cursor over a voxel about to be removed. */
  readonly cursorDelete: string;
}

const TOKEN_NAMES: Readonly<Record<keyof SceneColors, string>> = {
  backdropCenter: '--scene-backdrop-center',
  backdropEdge: '--scene-backdrop-edge',
  table: '--scene-table',
  tableFootprint: '--scene-table-footprint',
  gridMinor: '--scene-grid-minor',
  gridMajor: '--scene-grid-major',
  axisX: '--scene-axis-x',
  axisY: '--scene-axis-y',
  axisZ: '--scene-axis-z',
  lightKey: '--scene-light-key',
  lightSky: '--scene-light-sky',
  lightGround: '--scene-light-ground',
  cursorInner: '--scene-cursor-inner',
  cursorOuter: '--scene-cursor-outer',
  cursorDelete: '--scene-cursor-delete',
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
// The production build minifies the stylesheet, which shortens colors such as #ffffff.
const SHORT_HEX_COLOR = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;

/**
 * Reads the scene colors from the design tokens.
 *
 * @param element - Element whose computed style carries the tokens; the document root
 *   by default, where `tokens.css` declares them.
 * @returns The colors of the editing view, each as `#rrggbb`; the short `#rgb` notation
 *   is accepted and expanded.
 * @throws Error when a token is missing or is not a hexadecimal color, which means the
 *   token stylesheet is not loaded or was edited with another color notation.
 */
export function readSceneColors(
  element: Element = document.documentElement,
): SceneColors {
  const style = getComputedStyle(element);
  const read = (token: string): string => {
    const value = style
      .getPropertyValue(token)
      .trim()
      .replace(SHORT_HEX_COLOR, '#$1$1$2$2$3$3');
    if (!HEX_COLOR.test(value)) {
      throw new Error(
        `Design token ${token} is "${value}": expected a #rrggbb color. Check that src/styles/tokens.css is loaded and declares it.`,
      );
    }
    return value;
  };
  return {
    backdropCenter: read(TOKEN_NAMES.backdropCenter),
    backdropEdge: read(TOKEN_NAMES.backdropEdge),
    table: read(TOKEN_NAMES.table),
    tableFootprint: read(TOKEN_NAMES.tableFootprint),
    gridMinor: read(TOKEN_NAMES.gridMinor),
    gridMajor: read(TOKEN_NAMES.gridMajor),
    axisX: read(TOKEN_NAMES.axisX),
    axisY: read(TOKEN_NAMES.axisY),
    axisZ: read(TOKEN_NAMES.axisZ),
    lightKey: read(TOKEN_NAMES.lightKey),
    lightSky: read(TOKEN_NAMES.lightSky),
    lightGround: read(TOKEN_NAMES.lightGround),
    cursorInner: read(TOKEN_NAMES.cursorInner),
    cursorOuter: read(TOKEN_NAMES.cursorOuter),
    cursorDelete: read(TOKEN_NAMES.cursorDelete),
  };
}
