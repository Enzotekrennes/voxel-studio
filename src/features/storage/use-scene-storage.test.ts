/**
 * Unit tests of the `useSceneStorage` hook, with the start of the storage replaced by a
 * stub: the editor is announced ready once the storage has started, and also when its
 * start fails, in which case a message says that the automatic save is off.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../components/ui';

import { AUTOSAVE_DISABLED_MESSAGE, startSceneStorage } from './autosave';
import { useSceneStorage } from './use-scene-storage';

vi.mock('./autosave', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./autosave')>()),
  startSceneStorage: vi.fn(),
}));

beforeEach(() => {
  vi.spyOn(toast, 'warning');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
});

test('is ready once the storage has started, and stops it when unmounted', async () => {
  const stopStorage = vi.fn();
  vi.mocked(startSceneStorage).mockResolvedValue(stopStorage);

  const { result, unmount } = renderHook(() => useSceneStorage());

  expect(result.current).toBe(false);
  await waitFor(() => {
    expect(result.current).toBe(true);
  });
  expect(toast.warning).not.toHaveBeenCalled();
  unmount();
  expect(stopStorage).toHaveBeenCalledTimes(1);
});

test('is ready all the same when the storage fails to start, and says that nothing is saved', async () => {
  // Regression test of B-F10-1: a rejected start used to be left unhandled, and the
  // application waited forever on a blank page.
  const failure = new DOMException('The operation is insecure.', 'SecurityError');
  vi.mocked(startSceneStorage).mockRejectedValue(failure);

  const { result } = renderHook(() => useSceneStorage());

  await waitFor(() => {
    expect(result.current).toBe(true);
  });
  expect(toast.warning).toHaveBeenCalledTimes(1);
  expect(toast.warning).toHaveBeenCalledWith(AUTOSAVE_DISABLED_MESSAGE, {
    persistent: true,
    unique: true,
  });
  expect(console.error).toHaveBeenCalledWith(expect.any(String), failure);
});
