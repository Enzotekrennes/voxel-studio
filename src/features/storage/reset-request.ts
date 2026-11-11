/**
 * Escape hatch of the local storage: opening the application with `?reset` in its
 * address starts on an empty scene without restoring the one saved in the browser, for
 * the day a saved scene keeps the editor from starting. Exposes the name of the
 * parameter, `isResetRequested` and `clearResetRequest`. Only the address is read and
 * rewritten here: skipping the restoration is done by `autosave.ts`.
 */

/** Query parameter that asks for a start without the saved scene; its value is ignored. */
export const RESET_PARAMETER = 'reset';

/**
 * Tells whether the page was opened with the reset parameter in its address.
 *
 * @returns `true` for `?reset`, `?reset=1` or any other value, among other parameters or
 *   not; `false` once {@link clearResetRequest} has removed it.
 */
export function isResetRequested(): boolean {
  return new URLSearchParams(window.location.search).has(RESET_PARAMETER);
}

/**
 * Removes the reset parameter from the address shown by the browser, once the request
 * was honored: otherwise reloading the page would start empty again and discard the
 * scene built since.
 *
 * @remarks Rewrites the current history entry without loading anything; the other
 *   parameters and the fragment of the address are kept. Does nothing when the parameter
 *   is absent. A browser that refuses to rewrite the address is logged and otherwise
 *   ignored: the request was honored all the same.
 */
export function clearResetRequest(): void {
  const address = new URL(window.location.href);
  if (!address.searchParams.has(RESET_PARAMETER)) return;
  address.searchParams.delete(RESET_PARAMETER);
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${address.pathname}${address.search}${address.hash}`,
    );
  } catch (error) {
    // Only the look of the address is at stake: the editor must start anyway.
    console.warn('Removing the reset parameter from the address failed.', error);
  }
}
