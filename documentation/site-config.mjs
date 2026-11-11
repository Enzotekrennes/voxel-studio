/**
 * Deployment settings of the documentation site, read from environment variables and
 * validated before the build starts. Exposes `readSiteConfig`. The variables are described
 * in `.env.example`; none is required.
 * Nothing here knows about the pages or about Starlight: `astro.config.mjs` applies the
 * result.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Optional file holding the variables, next to this module; the environment wins. */
const ENV_FILE = fileURLToPath(new URL('./.env', import.meta.url));

/** Base path of a site served at the root of its domain; used when the variable is not set. */
const DEFAULT_BASE_PATH = '/';

/**
 * Shape of a base path: "/" alone, or "/" followed by segments that each end with "/".
 * Same rule as the `BASE_PATH` of the editor, so that both sites of one deployment are
 * configured the same way.
 */
const BASE_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~-]+\/)*$/;

/** Start of a Windows path ("C:/", "C:\"): what Git Bash turns "/voxel-studio/docs/" into. */
const WINDOWS_PATH_PATTERN = /^[A-Za-z]:[\\/]/;

/**
 * Reads a variable, treating an empty value as not set: a variable declared without a
 * value in a shell or in the settings of a deployment service arrives as an empty string.
 *
 * @param {string} name - Name of the environment variable.
 * @returns {string | undefined} Its value, or `undefined` when it is absent or empty.
 */
function readVariable(name) {
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

/**
 * Validates the base path of the site.
 *
 * @param {string | undefined} value - Value of `DOCS_BASE_PATH`.
 * @returns {string} The base path to build for; "/" when the variable is not set.
 * @throws {Error} When the value is not "/" or a path that starts and ends with "/". The
 *   message names the value and how to fix it: the build must stop rather than produce
 *   a site whose pages link to addresses that do not exist.
 */
function resolveBasePath(value) {
  if (value === undefined) return DEFAULT_BASE_PATH;
  const segments = value.split('/').slice(1, -1);
  if (
    BASE_PATH_PATTERN.test(value) &&
    !segments.includes('.') &&
    !segments.includes('..')
  ) {
    return value;
  }
  const hint = WINDOWS_PATH_PATTERN.test(value)
    ? ' The value looks like a Windows path: Git Bash rewrites variables that start with "/". Set DOCS_BASE_PATH in documentation/.env, or prefix the command with MSYS_NO_PATHCONV=1.'
    : '';
  throw new Error(
    `Invalid DOCS_BASE_PATH "${value}": it must start and end with "/" and hold, between the slashes, names made of letters, digits, ".", "_", "~" and "-" only. Examples: "/" or "/voxel-studio/docs/". Fix the DOCS_BASE_PATH environment variable or documentation/.env, then run the command again.${hint}`,
  );
}

/**
 * Validates an optional web address.
 *
 * @param {string} name - Name of the variable, for the error message.
 * @param {string | undefined} value - Value of the variable.
 * @returns {string | undefined} The address without a trailing "/", or `undefined` when
 *   the variable is not set.
 * @throws {Error} When the value is not an `https://` or `http://` address.
 */
function resolveWebAddress(name, value) {
  if (value === undefined) return undefined;
  if (URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)) {
    return value.replace(/\/+$/, '');
  }
  throw new Error(
    `Invalid ${name} "${value}": it must be a full web address starting with "https://". Fix the ${name} environment variable or documentation/.env, or leave it empty.`,
  );
}

/**
 * Reads the deployment settings of the site.
 *
 * @returns {{ basePath: string, siteUrl: string | undefined, repositoryUrl: string | undefined }}
 *   `basePath`: path the site is served under, starting and ending with "/". `siteUrl`:
 *   origin of the published site, or `undefined` when it is not known (no sitemap and
 *   no canonical address are then written). `repositoryUrl`: address of the source
 *   repository, or `undefined` (no link to it is then shown).
 * @throws {Error} When a variable is set to an invalid value.
 * @remarks Loads `documentation/.env` into the environment when the file exists;
 *   variables already set in the environment are kept.
 */
export function readSiteConfig() {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  return {
    basePath: resolveBasePath(readVariable('DOCS_BASE_PATH')),
    siteUrl: resolveWebAddress('DOCS_SITE_URL', readVariable('DOCS_SITE_URL')),
    repositoryUrl: resolveWebAddress(
      'DOCS_REPOSITORY_URL',
      readVariable('DOCS_REPOSITORY_URL'),
    ),
  };
}
