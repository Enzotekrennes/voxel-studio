/**
 * Runs before every Vitest test file: registers the DOM matchers
 * (`toBeInTheDocument`, `toHaveTextContent`, ...) and unmounts rendered components
 * after each test so that tests cannot see each other's DOM. The components are
 * unmounted before the `afterEach` hooks declared at the top level of the test file run
 * (see `sequence.hooks` in `vite.config.ts`), that is, while the globals, mocks and
 * timers the test replaced are still in place. A hook declared inside a `describe`
 * still runs before the unmount: restore there nothing a mounted component calls.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest globals are disabled, so Testing Library cannot register its own cleanup.
// Unmounting first runs the mount effects React had not run yet when the test ended,
// then the cleanup of every effect: both may call what the test stubbed.
afterEach(cleanup);
