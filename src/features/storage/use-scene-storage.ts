/**
 * React entry point of the local storage of the scene. Exposes `useSceneStorage`, the
 * hook the application root uses to restore the saved scene before showing the editor
 * and to keep saving it afterwards. The work itself is done by `autosave.ts`.
 */
import { useEffect, useState } from 'react';

import { startSceneStorage } from './autosave';

/**
 * Restores the scene saved in the browser when the component mounts, then saves the
 * scene automatically until it unmounts.
 *
 * @returns `false` while the saved scene is being read, `true` once the editor can be
 *   shown: the restored scene is then open in the editing store, or no scene is open
 *   when there was nothing to restore. Reading takes a few milliseconds and never fails
 *   (see `startSceneStorage`).
 * @remarks Mounting twice in a row (React strict mode) restores once and leaves a
 *   single automatic save running.
 */
export function useSceneStorage(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let unmounted = false;
    let stop: (() => void) | null = null;
    void startSceneStorage().then((stopStorage) => {
      if (unmounted) {
        stopStorage();
        return;
      }
      stop = stopStorage;
      setReady(true);
    });
    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);

  return ready;
}
