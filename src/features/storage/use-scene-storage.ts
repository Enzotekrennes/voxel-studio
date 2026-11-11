/**
 * React entry point of the local storage of the scene. Exposes `useSceneStorage`, the
 * hook the application root uses to restore the saved scene before showing the editor
 * and to keep saving it afterwards. The work itself is done by `autosave.ts`.
 */
import { useEffect, useState } from 'react';

import { toast } from '../../components/ui';

import { AUTOSAVE_DISABLED_MESSAGE, startSceneStorage } from './autosave';

/**
 * Restores the scene saved in the browser when the component mounts, then saves the
 * scene automatically until it unmounts.
 *
 * @returns `false` while the saved scene is being read, `true` once the editor can be
 *   shown: the restored scene is then open in the editing store, or no scene is open
 *   when there was nothing to restore, when the saved scene was left aside (unreadable,
 *   or too heavy to be displayed) or when the address of the page asks for a reset
 *   (`?reset`). Reading takes a few milliseconds and is not
 *   expected to fail (see `startSceneStorage`); should the storage fail to start all the
 *   same, the answer is `true` too: the editor is shown and runs unsaved.
 * @remarks Mounting twice in a row (React strict mode) restores once and leaves a
 *   single automatic save running. A storage that fails to start is logged, and a
 *   message says once that the automatic save is off.
 */
export function useSceneStorage(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let unmounted = false;
    let stop: (() => void) | null = null;
    startSceneStorage().then(
      (stopStorage) => {
        if (unmounted) {
          stopStorage();
          return;
        }
        stop = stopStorage;
        setReady(true);
      },
      (error: unknown) => {
        // Whatever went wrong, an editor that saves nothing is better than a page that
        // waits forever for its storage.
        console.error(
          'Automatic save disabled: the scene storage failed to start.',
          error,
        );
        toast.warning(AUTOSAVE_DISABLED_MESSAGE, { persistent: true, unique: true });
        if (!unmounted) setReady(true);
      },
    );
    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);

  return ready;
}
