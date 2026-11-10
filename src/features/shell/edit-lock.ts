/**
 * Words shown to the user when editing is locked or a new step is refused: the reason
 * in the tooltips of the disabled tools, undo and redo, and the messages shown when an
 * edit or the "next step" request is refused.
 * Exposes `editLockMessage`, `nextStepRefusalMessage`, `reportEditRefused` and
 * `reportNextStepResult`. Deciding
 * when editing is locked belongs to the steps feature; this file only words it.
 */
import { toast } from '../../components/ui';
import { editingStore, type EditLock } from '../editing';
import {
  EDIT_LOCK_EARLIER_STEP,
  EDIT_LOCK_PLAYBACK,
  type NextStepRefusal,
  type NextStepResult,
} from '../steps';

/** Message of each known editing lock, in French. */
const LOCK_MESSAGES: Readonly<Record<string, string>> = {
  [EDIT_LOCK_EARLIER_STEP]: 'Revenez à la dernière étape pour modifier la scène.',
  [EDIT_LOCK_PLAYBACK]: 'Arrêtez la lecture pour modifier la scène.',
};

/** Message of a lock whose code this version does not know (set by a future feature). */
const UNKNOWN_LOCK_MESSAGE = 'La scène ne peut pas être modifiée pour le moment.';

/**
 * Tells the user why the scene cannot be edited now.
 *
 * @param lock - Current editing lock.
 * @returns A sentence in French that says what to do to edit again.
 */
export function editLockMessage(lock: EditLock): string {
  return LOCK_MESSAGES[lock.code] ?? UNKNOWN_LOCK_MESSAGE;
}

/**
 * Tells the user why no step was created.
 *
 * @param reason - Refusal returned by `nextStep`.
 * @param lock - Current editing lock, used for `editing-locked`.
 * @returns A sentence in French, or `null` when the refusal needs no message: no scene
 *   open (nothing to say) or a tool gesture in progress (N pressed while dragging; the
 *   gesture ends normally and N can be pressed again).
 */
export function nextStepRefusalMessage(
  reason: NextStepRefusal,
  lock: EditLock | null,
): string | null {
  switch (reason) {
    case 'current-step-empty':
      return "L'étape en cours est vide : posez au moins un voxel avant de passer à la suivante.";
    case 'step-limit':
      // No-break space: the number must not be split across two lines.
      return "Nombre maximal d'étapes atteint (65 535).";
    case 'editing-locked':
      return lock === null ? UNKNOWN_LOCK_MESSAGE : editLockMessage(lock);
    case 'no-scene':
    case 'gesture-in-progress':
      return null;
  }
}

/**
 * Shows a refusal message, once: the same message is not stacked again while it is on
 * screen, so a burst of refused clicks shows a single message.
 *
 * @param message - Sentence in French.
 * @remarks Shows a warning toast.
 */
export function reportEditRefused(message: string): void {
  toast.warning(message, { unique: true });
}

/**
 * Tells the user why a "next step" request created no step; a created step needs no
 * message (the timeline shows and announces it).
 *
 * @param result - Outcome of `nextStep`, from the button or the N shortcut.
 * @remarks Shows a warning toast on refusal, not repeated while it is on screen. Reads
 *   the editing lock of the application editing store.
 */
export function reportNextStepResult(result: NextStepResult): void {
  if (result.ok) return;
  const message = nextStepRefusalMessage(result.reason, editingStore.getState().editLock);
  if (message !== null) reportEditRefused(message);
}
