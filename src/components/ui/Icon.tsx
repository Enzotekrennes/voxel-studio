/**
 * Icons drawn for Voxel Studio: inline SVG on a 20px grid, 1.5px rounded stroke, colored
 * by the text color of their parent. Exposes the `Icon` component and the `IconName` list.
 * No icon library and no icon taken from another product (see docs/design.md).
 */
import type { ReactElement } from 'react';

/**
 * Name of an icon of the set. The transport icons of the step timeline (`toStart` to
 * `toEnd`) move the replay; `addStep` creates a build step.
 */
export type IconName =
  | 'newScene'
  | 'open'
  | 'save'
  | 'importFile'
  | 'exportFile'
  | 'undo'
  | 'redo'
  | 'capture'
  | 'addVoxel'
  | 'removeVoxel'
  | 'paint'
  | 'box'
  | 'fill'
  | 'symmetry'
  | 'check'
  | 'toStart'
  | 'previousStep'
  | 'play'
  | 'pause'
  | 'nextStepView'
  | 'toEnd'
  | 'addStep'
  | 'chevronDown'
  | 'close'
  | 'keyboard'
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'spinner';

/**
 * Path data of each icon, in a 20 × 20 view box: one entry per {@link IconName}. The
 * compiler refuses a name without paths as well as paths without a name.
 */
const ICON_PATHS = {
  newScene: ['M5 2.75h6.5L15 6.25v11H5z', 'M11.25 2.75v3.5H15', 'M10 9v5M7.5 11.5h5'],
  open: [
    'M2.75 5.25a1.5 1.5 0 0 1 1.5-1.5h3.5l1.75 2h6.25a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H4.25a1.5 1.5 0 0 1-1.5-1.5z',
  ],
  save: [
    'M4.25 3.25h9.25l3.25 3.25v9.25a1 1 0 0 1-1 1H4.25a1 1 0 0 1-1-1V4.25a1 1 0 0 1 1-1z',
    'M6.75 3.25v3.5h6v-3.5',
    'M6.5 16.75v-5h7v5',
  ],
  importFile: [
    'M10 2.75v9M6.75 8.5 10 11.75l3.25-3.25',
    'M3 12.75v2.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-2.5',
  ],
  exportFile: [
    'M10 11.75v-9M6.75 6 10 2.75 13.25 6',
    'M3 12.75v2.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-2.5',
  ],
  undo: ['M7.5 4.5 4 8l3.5 3.5', 'M4.5 8h7a4.25 4.25 0 0 1 0 8.5H8'],
  redo: ['M12.5 4.5 16 8l-3.5 3.5', 'M15.5 8h-7a4.25 4.25 0 0 0 0 8.5H12'],
  capture: [
    'M3 7a1.5 1.5 0 0 1 1.5-1.5h2L8 3.75h4l1.5 1.75h2A1.5 1.5 0 0 1 17 7v7.75a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.75z',
    'M13 10.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  ],
  addVoxel: [
    'M7.5 6 12.5 8.75v5.5L7.5 17l-5-2.75v-5.5z',
    'M2.5 8.75l5 2.75 5-2.75M7.5 11.5V17',
    'M15.5 2.5v5M13 5h5',
  ],
  removeVoxel: [
    'M7.5 6 12.5 8.75v5.5L7.5 17l-5-2.75v-5.5z',
    'M2.5 8.75l5 2.75 5-2.75M7.5 11.5V17',
    'M13 5h5',
  ],
  paint: [
    'M8.75 11.25 16.25 3.75a1.4 1.4 0 0 1 2 2l-7.5 7.5',
    'M7.75 10.5c-1.8-.3-3.5 1-3.75 2.75-.15 1.1-.55 2.1-1.25 2.95 2.2.6 4.9.15 6.1-1.55.8-1.15.55-2.85-1.1-4.15z',
  ],
  // A block seen in perspective with its far corner marked: a box spanned by a drag.
  box: [
    'M3 7.25 7.25 3h9.75v9.75L12.75 17H3z',
    'M3 7.25h9.75V17M12.75 7.25 17 3',
    'M5.5 12.25h4.75',
    'M7.875 9.875v4.75',
  ],
  // A bucket tipping paint onto a surface: recolors a whole region.
  fill: [
    'M4.25 8.75 9.5 3.5l6 6-5.25 5.25a1.5 1.5 0 0 1-2.12 0L4.25 10.87a1.5 1.5 0 0 1 0-2.12z',
    'M4 9.5h11.25',
    'M16.75 13.25c.8 1.1 1.25 1.95 1.25 2.55a1.25 1.25 0 0 1-2.5 0c0-.6.45-1.45 1.25-2.55z',
  ],
  // Two halves of a shape facing each other across a dashed mirror line.
  symmetry: [
    'M10 2.75v1.5M10 7.25v1.5M10 11.25v1.5M10 15.75v1.5',
    'M7.5 5.5 3 14.5h4.5z',
    'M12.5 5.5l4.5 9h-4.5z',
  ],
  check: ['M5 10.5 8.25 13.75 15 6.75'],
  toStart: [
    'M4.25 4.5v11',
    'M10.25 5.25 6.25 10l4 4.75z',
    'M15.75 5.25 11.75 10l4 4.75z',
  ],
  previousStep: ['M5.75 4.5v11', 'M14.75 4.75v10.5L8 10z'],
  play: ['M6.5 4.25v11.5L15.5 10z'],
  pause: ['M7.25 4.5v11M12.75 4.5v11'],
  nextStepView: ['M14.25 4.5v11', 'M5.25 4.75v10.5L12 10z'],
  toEnd: ['M15.75 4.5v11', 'M9.75 5.25 13.75 10l-4 4.75z', 'M4.25 5.25 8.25 10l-4 4.75z'],
  addStep: ['M10 4.25v11.5M4.25 10h11.5'],
  chevronDown: ['M6 8l4 4 4-4'],
  close: ['M5.5 5.5l9 9M14.5 5.5l-9 9'],
  keyboard: [
    'M3.75 5h12.5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3.75a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    'M5.75 8h.5M8.75 8h.5M11.75 8h.5M14.25 8h.01M6.5 12h7',
  ],
  info: [
    'M17.25 10a7.25 7.25 0 1 1-14.5 0 7.25 7.25 0 0 1 14.5 0z',
    'M10 9v5M10 6.25v.5',
  ],
  success: [
    'M17.25 10a7.25 7.25 0 1 1-14.5 0 7.25 7.25 0 0 1 14.5 0z',
    'M6.75 10.25 9 12.5l4.25-4.5',
  ],
  warning: ['M10 3.25 17.25 16H2.75z', 'M10 8v3.75M10 13.75v.5'],
  error: [
    'M17.25 10a7.25 7.25 0 1 1-14.5 0 7.25 7.25 0 0 1 14.5 0z',
    'M10 6v5M10 13.75v.5',
  ],
  spinner: ['M10 2.75a7.25 7.25 0 1 1-7.25 7.25'],
} satisfies Record<IconName, readonly string[]>;

/** Props of {@link Icon}. */
export interface IconProps {
  /** Icon to draw. */
  readonly name: IconName;
  /** Extra class, used for instance to spin the loading indicator. */
  readonly className?: string;
}

/**
 * Draws one icon at the size of the `--size-icon` token, in the current text color.
 * Icons are decorative: the control that holds one carries the text alternative
 * (visible label or `aria-label`), so the SVG is hidden from assistive technologies.
 *
 * @param props - See {@link IconProps}.
 * @returns The SVG element.
 */
export function Icon({ name, className }: IconProps): ReactElement {
  return (
    <svg
      className={className === undefined ? 'icon' : `icon ${className}`}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
