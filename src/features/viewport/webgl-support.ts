/**
 * Detection of WebGL 2, which the viewport renderer requires.
 * Exposes `isWebGL2Available`.
 */

/**
 * Tells whether the browser can create a WebGL 2 context (present and not disabled).
 *
 * @returns `true` when a WebGL 2 context could be created on a scratch canvas.
 * @remarks The scratch context is released right away, so the check does not count
 *   against the browser's limit of live contexts.
 */
export function isWebGL2Available(): boolean {
  if (typeof WebGL2RenderingContext === 'undefined') return false;
  const context = document.createElement('canvas').getContext('webgl2');
  if (context === null) return false;
  context.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
}
