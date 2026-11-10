/**
 * Focus helper shared by the components that show extra help on keyboard focus only.
 * Exposes `hasKeyboardFocus`.
 */

/**
 * Tells whether an element got the focus from the keyboard rather than from a click,
 * using the browser's own `:focus-visible` heuristic.
 *
 * @param element - The element that just received the focus.
 * @returns `true` for keyboard focus; also `true` on engines that do not support
 *   `:focus-visible` (test DOM), where showing the help is the safe side.
 */
export function hasKeyboardFocus(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}
