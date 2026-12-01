/**
 * Browser features the simulated DOM of the unit tests lacks, stubbed for the shell
 * tests: `matchMedia` (window width) and the modal methods of `<dialog>`. Not part of
 * the public API.
 */
import { vi } from 'vitest';

/**
 * Makes `window.matchMedia` answer as a window of the given width class, and gives
 * `<dialog>` working `showModal` and `close` methods (the `open` attribute only: no
 * focus trap, no backdrop).
 *
 * @param wide - Whether every `min-width` query matches (a window of 1024px and more).
 * @remarks Replaces globals and prototype methods; call `vi.unstubAllGlobals()` after
 *   the test to restore `matchMedia`, in an `afterEach` hook at the top level of the
 *   test file: the rendered components, which may still subscribe to the window width
 *   while they are unmounted, are gone by then (see `vitest.setup.ts`). The dialog
 *   methods stay installed (harmless).
 */
export function stubBrowser(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
}
