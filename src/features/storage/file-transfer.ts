/**
 * Exchange of files with the user's disk, shared by every file action: `pickFile` opens
 * the file picker of the browser, `downloadFile` starts a download and `sceneFileName`
 * turns a scene name into a safe file name. Knows no file format.
 */
import { normalizeSceneName } from '../scene';

/** File name used when nothing usable is left of a scene name. */
const FALLBACK_BASE_NAME = 'scene';

/** Characters refused in file names by Windows, the strictest of the three systems. */
const FORBIDDEN_FILE_NAME_CHARACTERS = new Set('\\/:*?"<>|');

/** First character code that is not a control character. */
const FIRST_PRINTABLE_CODE = 0x20;

/**
 * Time after which the address of a downloaded content is released, in milliseconds.
 * Chromium has taken the content when the click on the link returns, but Firefox and
 * Safari may only fetch it later, once the click is handled or the user has allowed the
 * download: released at once, the download can fail there. 40 seconds cover that, and
 * the content, which stays in memory meanwhile, is not kept much longer than needed.
 */
export const DOWNLOAD_URL_REVOKE_DELAY_MS = 40_000;

/** Tells whether a character cannot be part of a file name on every system. */
function isForbiddenInFileName(character: string): boolean {
  return (
    FORBIDDEN_FILE_NAME_CHARACTERS.has(character) ||
    character.charCodeAt(0) < FIRST_PRINTABLE_CODE
  );
}

/**
 * Builds the name of a file from the name of a scene.
 *
 * @param sceneName - Name of the scene, as shown in the top bar.
 * @param extension - Extension with its dot, for example `.voxstudio`.
 * @returns The scene name, cleaned by the rules of a scene name (`normalizeSceneName`:
 *   Unicode format characters such as U+202E removed, so that the name cannot display
 *   another extension than its own; the default scene name for an empty one), with
 *   forbidden characters replaced by `-` and without leading or trailing dots and
 *   spaces, followed by the extension; `scene` + extension when nothing is left.
 */
export function sceneFileName(sceneName: string, extension: string): string {
  // The rules of a scene name again: nothing guarantees that the name went through them.
  const base = Array.from(normalizeSceneName(sceneName), (character) =>
    isForbiddenInFileName(character) ? '-' : character,
  )
    .join('')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return `${base === '' ? FALLBACK_BASE_NAME : base}${extension}`;
}

/**
 * Starts the download of a file by the browser.
 *
 * @param content - Content of the file: text or bytes.
 * @param fileName - Name proposed for the file, extension included.
 * @param mediaType - Media type of the content, for example `application/json`.
 * @remarks Clicks a temporary link to an object URL, which is revoked
 *   `DOWNLOAD_URL_REVOKE_DELAY_MS` later: the content stays in memory until then, or
 *   until the page is left.
 */
export function downloadFile(
  content: string | ArrayBuffer,
  fileName: string,
  mediaType: string,
): void {
  const url = URL.createObjectURL(new Blob([content], { type: mediaType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, DOWNLOAD_URL_REVOKE_DELAY_MS);
}

/**
 * Lets the user choose one file with the file picker of the browser.
 *
 * @param accept - Comma-separated extensions or media types offered by the picker, for
 *   example `.voxstudio` or `.vox`. A hint only: the user can still choose any file, so
 *   the content must be validated.
 * @returns The chosen file, or `null` when the picker was closed without a choice. The
 *   content of the file is not read.
 * @remarks Adds a hidden file input to the page for the time of the choice. Must be
 *   called from a user gesture (click, shortcut), otherwise browsers do not open the
 *   picker.
 */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.hidden = true;
    const settle = (file: File | null): void => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => {
      settle(input.files?.[0] ?? null);
    });
    input.addEventListener('cancel', () => {
      settle(null);
    });
    // Attached to the page: some browsers ignore a click on a detached file input.
    document.body.append(input);
    input.click();
  });
}
