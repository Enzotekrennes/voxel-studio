/**
 * Component test of the 3D failure message: a view that throws while starting is
 * replaced by an explanation in French, and "Réessayer" mounts it again.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { expect, test, vi } from 'vitest';

import { ViewportErrorBoundary } from './ViewportErrorBoundary';

test('replaces a view that failed to start with a message, and retries on demand', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let attempts = 0;
  /** A view whose engine fails on the first start only. */
  function FlakyView() {
    useEffect(() => {
      attempts += 1;
      if (attempts === 1) throw new Error('WebGL context lost');
    }, []);
    return <p>Vue prête</p>;
  }

  render(
    <ViewportErrorBoundary>
      <FlakyView />
    </ViewportErrorBoundary>,
  );

  expect(screen.getByRole('alert')).toHaveTextContent("La vue 3D n'a pas pu démarrer.");
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(screen.getByText('Vue prête')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  consoleError.mockRestore();
});
