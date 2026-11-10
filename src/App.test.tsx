/**
 * Component test of the application root: checks what a visitor sees on first load.
 * The simulated browser has no WebGL 2, so this covers the fallback message.
 */
import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { App } from './App';

test('explains in French that 3D is unavailable when the browser has no WebGL 2', () => {
  render(<App />);

  expect(screen.getByRole('main')).toContainElement(screen.getByRole('alert'));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Ce navigateur ne peut pas afficher la 3D (WebGL 2 désactivé ou absent). Essayez une version récente de Chrome, Firefox ou Edge.',
  );
  expect(document.querySelector('canvas')).toBeNull();
});
