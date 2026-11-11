/**
 * Component test of the application root: checks what a visitor sees on first load.
 * The simulated browser has no WebGL 2 and no IndexedDB, so this covers the full-screen
 * fallback message that replaces the editor, shown once the application has found out
 * that there is no saved scene to restore.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from './App';
import { clearToasts } from './components/ui';
import { stubBrowser } from './features/shell/test-support';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearToasts();
});

test('explains in French that 3D is unavailable when the browser has no WebGL 2', async () => {
  stubBrowser(true);
  // Without IndexedDB the application warns that the automatic save is off.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  render(<App />);
  await screen.findByRole('main');

  expect(screen.getByRole('main')).toContainElement(screen.getByRole('alert'));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Ce navigateur ne peut pas afficher la 3D (WebGL 2 désactivé ou absent). Essayez une version récente de Chrome, Firefox ou Edge.',
  );
  expect(screen.queryByRole('toolbar')).toBeNull();
  expect(document.querySelector('canvas')).toBeNull();
});
