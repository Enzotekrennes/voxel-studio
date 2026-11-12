/**
 * Temporary messages (toasts): the list of messages on screen and the API to show them
 * from anywhere, React or not: `toast.info`, `toast.success`, `toast.warning`,
 * `toast.error`, `dismissToast`. Rendering is done by `ToastRegion`, mounted once.
 * Timing of the automatic dismissal lives in the rendered toast (it pauses on hover).
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/** Status of a message; sets its color, its icon and how it is announced. */
export type ToastTone = 'info' | 'success' | 'warning' | 'error';

/** Button shown in a message, for the next step ("Choisir un autre fichier"). */
export interface ToastAction {
  /** Text of the button, in French. */
  readonly label: string;
  /** Action run on click; the message closes afterwards. */
  readonly onSelect: () => void;
}

/** Options of a message. */
export interface ToastOptions {
  /** Button offered in the message. */
  readonly action?: ToastAction;
  /**
   * Keeps the message until the user closes it. Errors are always persistent; other
   * messages disappear after a few seconds unless this is set.
   */
  readonly persistent?: boolean;
  /**
   * Shows the message only if the same text with the same status is not already on
   * screen; otherwise the call returns the id of the message already shown. Use it for
   * messages a repeated gesture can trigger in bursts (clicks refused during a replay).
   */
  readonly unique?: boolean;
}

/** A message on screen. */
export interface Toast {
  /** Unique id, returned by the call that showed it. */
  readonly id: number;
  readonly tone: ToastTone;
  /** Text of the message, in French. */
  readonly message: string;
  readonly action?: ToastAction;
  /** Whether the message stays until closed. */
  readonly persistent: boolean;
}

/** Most messages shown at once (design.md): the oldest goes when a fourth arrives. */
export const MAX_VISIBLE_TOASTS = 3;

interface ToastState {
  readonly toasts: readonly Toast[];
}

const toastStore = createStore<ToastState>()(() => ({ toasts: [] }));
let lastToastId = 0;

/** Adds a message and drops the oldest ones beyond the visible limit. */
function showToast(tone: ToastTone, message: string, options: ToastOptions = {}): number {
  if (options.unique === true) {
    const shown = toastStore
      .getState()
      .toasts.find((existing) => existing.tone === tone && existing.message === message);
    if (shown !== undefined) return shown.id;
  }
  lastToastId += 1;
  const created: Toast = {
    id: lastToastId,
    tone,
    message,
    action: options.action,
    persistent: tone === 'error' || options.persistent === true,
  };
  toastStore.setState((state) => ({
    toasts: [...state.toasts, created].slice(-MAX_VISIBLE_TOASTS),
  }));
  return created.id;
}

/**
 * Shows temporary messages at the bottom right of the editor, above the step timeline.
 * Each function takes the message in French and optional {@link ToastOptions}, and
 * returns the id of the message for {@link dismissToast}.
 *
 * - `info`, `success`, `warning`: polite announcement, gone after 4 s (kept while hovered
 *   or focused) unless `persistent`.
 * - `error`: assertive announcement (`role="alert"`), stays until closed.
 *
 * @example
 * toast.success('Scène enregistrée dans le navigateur · 14:32');
 * toast.error('Import impossible : …', { action: { label: 'Choisir un autre fichier', onSelect } });
 */
export const toast = {
  /**
   * Shows a neutral message: a fact the user should know, neither a success nor a
   * problem (nothing to export, an update is available).
   *
   * @param message - Text of the message, in French.
   * @param options - Button, persistence and deduplication of the message.
   * @returns Id of the message on screen (the one already shown, with `unique`), to pass
   *   to {@link dismissToast}.
   */
  info: (message: string, options?: ToastOptions): number =>
    showToast('info', message, options),
  /**
   * Shows the confirmation of an action that worked (scene saved, file exported).
   *
   * @param message - Text of the message, in French.
   * @param options - Button, persistence and deduplication of the message.
   * @returns Id of the message on screen (the one already shown, with `unique`), to pass
   *   to {@link dismissToast}.
   */
  success: (message: string, options?: ToastOptions): number =>
    showToast('success', message, options),
  /**
   * Shows a warning: the editor carries on, but something did not go as the user may
   * expect (a file imported in part, a saved scene left aside, an edit refused).
   *
   * @param message - Text of the message, in French.
   * @param options - Button, persistence and deduplication of the message.
   * @returns Id of the message on screen (the one already shown, with `unique`), to pass
   *   to {@link dismissToast}.
   */
  warning: (message: string, options?: ToastOptions): number =>
    showToast('warning', message, options),
  /**
   * Shows the failure of an action, announced at once to assistive technologies. The
   * message stays until the user closes it, whatever `persistent` says.
   *
   * @param message - Text of the message, in French: what failed and what to do next.
   * @param options - Button and deduplication of the message.
   * @returns Id of the message on screen (the one already shown, with `unique`), to pass
   *   to {@link dismissToast}.
   */
  error: (message: string, options?: ToastOptions): number =>
    showToast('error', message, options),
};

/**
 * Removes a message from the screen. Unknown or already removed ids are ignored.
 *
 * @param id - Id returned when the message was shown.
 */
export function dismissToast(id: number): void {
  toastStore.setState((state) => ({
    toasts: state.toasts.filter((shown) => shown.id !== id),
  }));
}

/** Removes every message; used when the editor is unmounted and by tests. */
export function clearToasts(): void {
  toastStore.setState({ toasts: [] });
}

/**
 * Reads the messages on screen from a React component.
 *
 * @returns The messages, oldest first.
 */
export function useToasts(): readonly Toast[] {
  return useStore(toastStore, (state) => state.toasts);
}
