/**
 * Base path of the application: the URL path the build is served under, "/" for a site
 * at the root of its domain or "/voxel-studio/" for a GitHub Pages project site. Exposes
 * `resolveBasePath`, which reads and validates the `BASE_PATH` environment variable for
 * the build configuration (`vite.config.ts`), and `SERVICE_WORKER_FILE`, the name of the
 * service worker script, shared by the build configuration and the registration code so
 * that both agree on its URL.
 *
 * Asset URLs, the web manifest and the scope of the service worker all derive from the
 * base path. The running application does not call `resolveBasePath`: it reads the
 * result from `import.meta.env.BASE_URL`.
 *
 * @module
 */

/** Base path of a site served at the root of its domain; used when `BASE_PATH` is not set. */
export const DEFAULT_BASE_PATH = '/';

/** File name of the service worker script, at the root of the build. */
export const SERVICE_WORKER_FILE = 'sw.js';

/**
 * Shape of a base path: "/" alone, or "/" followed by segments that each end with "/".
 * A segment holds only characters that need no escaping in a URL path, which leaves out
 * spaces, queries and fragments, and is never empty: "//host/" would send every asset
 * request to another domain.
 */
const BASE_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~-]+\/)*$/;

/** Start of a Windows path ("C:/", "C:\"): what Git Bash turns "/voxel-studio/" into. */
const WINDOWS_PATH_PATTERN = /^[A-Za-z]:[\\/]/;

/**
 * Tells what is wrong with a base path.
 *
 * @param value - Candidate base path, not empty.
 * @returns The rule the value breaks, as the end of a sentence starting with
 *   "it must…", or `null` when the value is valid.
 */
function basePathProblem(value: string): string | null {
  if (!value.startsWith('/')) return 'it must start with "/"';
  if (!value.endsWith('/')) return 'it must end with "/"';
  const segments = value.split('/').slice(1, -1);
  if (
    !BASE_PATH_PATTERN.test(value) ||
    segments.includes('.') ||
    segments.includes('..')
  ) {
    return 'it must hold, between the slashes, non-empty names made of letters, digits, ".", "_", "~" and "-" only';
  }
  return null;
}

/**
 * Validates the base path given by the `BASE_PATH` environment variable.
 *
 * @param value - Value of the variable; `undefined` or empty when it is not set.
 * @returns The base path to build for: `value` when it is valid, "/" when it is not set.
 * @throws Error when the value does not start and end with "/" or holds anything else
 *   than plain path segments. The message names the value, the broken rule and where to
 *   fix it, and is meant to be shown as is: the build must stop rather than produce a
 *   site whose assets cannot be found.
 */
export function resolveBasePath(value: string | undefined): string {
  // Empty counts as not set, on purpose: a variable declared without a value in a shell,
  // a `.env` file or the settings of a deployment service arrives as an empty string.
  if (value === undefined || value === '') return DEFAULT_BASE_PATH;
  const problem = basePathProblem(value);
  if (problem === null) return value;
  const hint = WINDOWS_PATH_PATTERN.test(value)
    ? ' The value looks like a Windows path: Git Bash rewrites variables that start with "/". Set BASE_PATH in a .env file, or prefix the command with MSYS_NO_PATHCONV=1.'
    : '';
  throw new Error(
    `Invalid BASE_PATH "${value}": ${problem}. Examples: "/" or "/voxel-studio/". Fix the BASE_PATH environment variable or the .env file, then run the command again.${hint}`,
  );
}
