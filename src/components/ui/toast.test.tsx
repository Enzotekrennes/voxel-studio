/**
 * Tests of the temporary messages: the `toast` API and the rendered region (roles,
 * automatic dismissal, persistence of errors, limit of three, action button).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearToasts, toast } from './toast';
import { ToastRegion } from './ToastRegion';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => {
    clearToasts();
  });
  vi.useRealTimers();
});

describe('ToastRegion', () => {
  test('announces a success politely and removes it after 4 seconds', () => {
    render(<ToastRegion />);
    act(() => {
      toast.success('Scène enregistrée');
    });

    expect(screen.getByRole('status')).toHaveTextContent('Scène enregistrée');
    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(screen.queryByRole('status')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('keeps an error as an alert until it is closed', () => {
    render(<ToastRegion />);
    act(() => {
      toast.error('Import impossible');
      vi.advanceTimersByTime(60_000);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Import impossible');
    fireEvent.click(screen.getByRole('button', { name: 'Fermer le message' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('keeps a message while the pointer is over it', () => {
    render(<ToastRegion />);
    act(() => {
      toast.info('Astuce');
    });
    const toastElement = screen.getByRole('status').closest('.toast');
    if (toastElement === null) throw new Error('The message has no toast frame.');
    fireEvent.pointerEnter(toastElement);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(screen.getByRole('status')).toHaveTextContent('Astuce');
  });

  test('shows three messages at most, dropping the oldest', () => {
    render(<ToastRegion />);
    act(() => {
      toast.warning('un');
      toast.warning('deux');
      toast.warning('trois');
      toast.warning('quatre');
    });

    const messages = screen.getAllByRole('status').map((element) => element.textContent);
    expect(messages).toEqual(['deux', 'trois', 'quatre']);
  });

  test('runs the action of a message, then closes it', () => {
    const onSelect = vi.fn();
    render(<ToastRegion />);
    act(() => {
      toast.error('Import impossible', {
        action: { label: 'Choisir un autre fichier', onSelect },
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un autre fichier' }));

    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('does not stack a unique message already on screen, but shows it again later', () => {
    render(<ToastRegion />);
    let first = 0;
    let second = 0;
    act(() => {
      first = toast.warning('Arrêtez la lecture', { unique: true });
      second = toast.warning('Arrêtez la lecture', { unique: true });
    });
    expect(second).toBe(first);
    expect(screen.getAllByRole('status')).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByRole('status')).toBeNull();
    act(() => {
      toast.warning('Arrêtez la lecture', { unique: true });
    });
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
});
