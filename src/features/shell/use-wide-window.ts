/**
 * Tells React components whether the window is wide enough for the editor (1024px and
 * more, see `--size-min-editor-width` in the design tokens). Exposes `useWideWindow`.
 */
import { useSyncExternalStore } from 'react';

/** Same value as the `--size-min-editor-width` token; media queries cannot read tokens. */
const WIDE_WINDOW_QUERY = '(min-width: 1024px)';

/** Subscribes to changes of the media query. */
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE_WINDOW_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/** Reads the media query now. */
function isWide(): boolean {
  return window.matchMedia(WIDE_WINDOW_QUERY).matches;
}

/**
 * Follows the width of the window.
 *
 * @returns `true` while the window is at least 1024px wide; the component renders again
 *   when the window crosses that width.
 */
export function useWideWindow(): boolean {
  return useSyncExternalStore(subscribe, isWide);
}
