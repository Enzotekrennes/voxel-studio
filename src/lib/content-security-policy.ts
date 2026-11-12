/**
 * Content Security Policy of the published site: what the page may load and run, so that
 * markup or script injected into it (through a flaw of the application or of another
 * site sharing its origin) stays inert. Exposes the directives, the policy as text, the
 * function that writes it into the HTML entry page, and the Vite plugin that does so in
 * production builds.
 *
 * The site is static and hosted without control over the HTTP headers, so the policy is
 * delivered by a `<meta http-equiv>` element. Three directives are ignored by browsers
 * there and are therefore absent: `frame-ancestors` (the page can still be framed by
 * another site), `report-uri` / `report-to` (violations are not reported anywhere) and
 * `sandbox`. The element only protects the page that carries it, and does not apply to
 * the service worker, which runs under the headers of its own script.
 *
 * Used by the build configuration (`vite.config.ts`) only: nothing here runs in the
 * browser. The development server gets no policy (see `contentSecurityPolicyPlugin`).
 *
 * @module
 */
import type { Plugin } from 'vite';

/**
 * The directives of the policy, each with the sources it allows. Every change here is a
 * change of what the published page can do: `e2e/content-security-policy.spec.ts` holds
 * the expected policy a second time on purpose, and walks through the application to
 * prove that nothing it does is refused.
 */
export const CONTENT_SECURITY_POLICY_DIRECTIVES = {
  // Fallback of every kind of content not listed below (fonts, media, frames...): the
  // application loads none of them (system fonts, no audio or video, no frame). 'none'
  // rather than 'self', so that each kind the page needs is spelled out here, and
  // because 'self' is a whole origin: on GitHub Pages, every site of the account.
  'default-src': ["'none'"],
  // The scripts of the build, files of the same origin (`<script src>` and
  // `<link rel="modulepreload">`). Neither 'unsafe-inline' nor 'unsafe-eval': the page
  // has no inline script nor event handler attribute, the service worker is registered
  // from the bundle, and Zod is told not to compile schemas (`zod-configuration.ts`).
  'script-src': ["'self'"],
  // The stylesheet of the build. Without 'unsafe-inline': the `style` props of React
  // and the sizes Three.js gives its canvas are written through the style object of the
  // element (`element.style.width = ...`), which no directive governs, unlike a `style`
  // attribute in markup or a `<style>` element. The application has neither.
  'style-src': ["'self'"],
  // The tab icon and the icons of the web manifest. The textures of the 3D view are
  // built from typed arrays and canvases, and a PNG capture is encoded from the canvas:
  // none of them is an image request. `blob:` is not needed either: a download (project
  // file, `.glb`, `.vox`, PNG capture) is a link to a `blob:` address followed by the
  // browser, a navigation, which no fetch directive governs. Nor is `data:`: the
  // application shows no image written in an address.
  'img-src': ["'self'"],
  // The service worker (`sw.js`), the only worker of the application.
  'worker-src': ["'self'"],
  // The web manifest added by the build (`manifest.webmanifest`).
  'manifest-src': ["'self'"],
  // Requests made by scripts. The application sends none today (no telemetry, no remote
  // file); the same origin stays allowed for the files of the site itself.
  'connect-src': ["'self'"],
  // No plugin content (`<object>`, `<embed>`). Already implied by the fallback; stated
  // because it is the directive auditing tools look for first.
  'object-src': ["'none'"],
  // No `<base>` element: an injected one would redirect every relative address.
  'base-uri': ["'none'"],
  // No form is ever sent: the only form (new scene) is handled by script.
  'form-action': ["'none'"],
} as const satisfies Record<string, readonly string[]>;

/** The policy as written in the page: `directive source source; directive source; ...`. */
export const CONTENT_SECURITY_POLICY: string = Object.entries(
  CONTENT_SECURITY_POLICY_DIRECTIVES,
)
  .map(([directive, sources]) => `${directive} ${sources.join(' ')}`)
  .join('; ');

/**
 * The declaration of the character encoding, after which the policy is written: the
 * encoding must stay within the first bytes of the page, and the policy must come before
 * anything it governs.
 */
const CHARSET_DECLARATION_PATTERN = /<meta\s+charset=[^>]*>/i;

/**
 * Writes the policy into an HTML page, right after the declaration of its character
 * encoding. A policy only governs what follows it: placed there, it precedes every
 * script and stylesheet of the page, wherever the build adds them in the head.
 *
 * @param html - The HTML entry page, with a `<meta charset>` element in its head.
 * @returns The page with the `<meta http-equiv="Content-Security-Policy">` element.
 * @throws Error when the page has no `<meta charset>` element: the build must stop
 *   rather than publish a page without policy.
 */
export function addContentSecurityPolicy(html: string): string {
  const declaration = CHARSET_DECLARATION_PATTERN.exec(html);
  if (declaration === null) {
    throw new Error(
      'Cannot add the Content Security Policy: index.html has no <meta charset> element to write it after. Restore that element at the top of the <head>.',
    );
  }
  const end = declaration.index + declaration[0].length;
  const policy = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`;
  return `${html.slice(0, end)}\n    ${policy}${html.slice(end)}`;
}

/**
 * Vite plugin that writes the policy into the entry page of production builds.
 *
 * Builds only: the development server runs an inline script in the page (the React
 * Refresh preamble) and opens a WebSocket for hot module replacement, both of which the
 * policy would refuse. This is also why the element is not written in `index.html`.
 *
 * @returns The plugin, to add to the `plugins` of the Vite configuration.
 */
export function contentSecurityPolicyPlugin(): Plugin {
  return {
    name: 'voxel-studio:content-security-policy',
    apply: 'build',
    transformIndexHtml: addContentSecurityPolicy,
  };
}
