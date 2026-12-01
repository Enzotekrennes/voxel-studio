/**
 * Test of the unit-test setup itself (`vitest.setup.ts` and the hook order set in
 * `vite.config.ts`): the components a test rendered are unmounted before the top-level
 * `afterEach` hooks of its file restore the browser features the test replaced. A
 * component may reach for such a feature while it unmounts, or in mount effects that
 * React had not run yet when the test ended, which the unmount runs first.
 */
import { render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

// What a test file of the project does after each test; the simulated DOM has no
// `matchMedia` of its own, so that restoring it leaves nothing to call.
afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Asks the browser for a media query when it unmounts, as a component that stops
 * following the size of the window.
 *
 * @returns Nothing to display.
 */
function Probe() {
  useEffect(
    () => () => {
      window.matchMedia('(min-width: 1px)');
    },
    [],
  );
  return null;
}

test('unmounts the rendered components before the test file restores the globals', ({
  onTestFinished,
}) => {
  const matchMedia = vi.fn();
  vi.stubGlobal('matchMedia', matchMedia);
  render(<Probe />);

  // Runs after every `afterEach` hook, the one of the setup file included.
  onTestFinished(() => {
    expect(matchMedia).toHaveBeenCalledExactlyOnceWith('(min-width: 1px)');
  });
});
