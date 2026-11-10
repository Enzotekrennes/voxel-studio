/**
 * Runs before every Vitest test file: registers the DOM matchers
 * (`toBeInTheDocument`, `toHaveTextContent`, ...) and unmounts rendered components
 * after each test so that tests cannot see each other's DOM.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest globals are disabled, so Testing Library cannot register its own cleanup.
afterEach(cleanup);
