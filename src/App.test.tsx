/**
 * Component test of the application root: checks what a visitor sees on first load.
 */
import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { App } from './App';

test('shows the product name as the main heading and the French description', () => {
  render(<App />);

  expect(
    screen.getByRole('heading', { level: 1, name: 'Voxel Studio' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveTextContent(
    'Éditeur de voxels : construisez votre maquette étape par étape.',
  );
});
