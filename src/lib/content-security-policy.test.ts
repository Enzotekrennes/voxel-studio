/**
 * Unit tests of the Content Security Policy of the build: what the policy allows, how it
 * is written into the entry page, and the fact that the plugin leaves the development
 * server alone. What the browser does with the policy is tested end to end
 * (`e2e/content-security-policy.spec.ts`).
 */
import { describe, expect, test } from 'vitest';

import {
  CONTENT_SECURITY_POLICY,
  CONTENT_SECURITY_POLICY_DIRECTIVES,
  addContentSecurityPolicy,
  contentSecurityPolicyPlugin,
} from './content-security-policy';

/** An entry page as the build hands it to the plugin, reduced to what matters. */
const ENTRY_PAGE = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Voxel Studio</title>
    <script type="module" crossorigin src="/assets/index.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

describe('CONTENT_SECURITY_POLICY', () => {
  test('is written as directives separated by semicolons, each followed by its sources', () => {
    expect(
      CONTENT_SECURITY_POLICY.startsWith("default-src 'none'; script-src 'self'; "),
    ).toBe(true);
    expect(CONTENT_SECURITY_POLICY.split('; ')).toHaveLength(
      Object.keys(CONTENT_SECURITY_POLICY_DIRECTIVES).length,
    );
    expect(CONTENT_SECURITY_POLICY.endsWith("form-action 'none'")).toBe(true);
  });

  test('fits in a double-quoted attribute', () => {
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/["<>&]/);
  });

  test('allows scripts and styles from the files of the site only', () => {
    expect(CONTENT_SECURITY_POLICY_DIRECTIVES['script-src']).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY_DIRECTIVES['style-src']).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY_DIRECTIVES['default-src']).toEqual(["'none'"]);
  });

  test('names no other origin, no wildcard, and no inline or evaluated code', () => {
    const sources = new Set(Object.values(CONTENT_SECURITY_POLICY_DIRECTIVES).flat());
    expect([...sources].sort()).toEqual(["'none'", "'self'"]);
  });

  test('has none of the directives that browsers ignore in a meta element', () => {
    for (const ignored of ['frame-ancestors', 'report-uri', 'report-to', 'sandbox']) {
      expect(CONTENT_SECURITY_POLICY_DIRECTIVES).not.toHaveProperty(ignored);
    }
  });
});

describe('addContentSecurityPolicy', () => {
  test('writes the policy once, right after the character encoding', () => {
    const page = addContentSecurityPolicy(ENTRY_PAGE);
    const policy = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`;

    expect(page.split(policy)).toHaveLength(2);
    expect(page).toContain(
      `<meta charset="UTF-8" />\n    ${policy}\n    <meta name="viewport"`,
    );
  });

  test('puts the policy before every script and stylesheet of the page', () => {
    const page = addContentSecurityPolicy(ENTRY_PAGE);
    const policyIndex = page.indexOf('Content-Security-Policy');

    expect(policyIndex).toBeLessThan(page.indexOf('<script'));
    expect(policyIndex).toBeLessThan(page.indexOf('<link'));
  });

  test('changes nothing else in the page', () => {
    const page = addContentSecurityPolicy(ENTRY_PAGE);
    const withoutPolicy = page.replace(/\n {4}<meta http-equiv=[^>]*>/, '');

    expect(withoutPolicy).toBe(ENTRY_PAGE);
  });

  test('accepts a character encoding written without the closing slash, in any case', () => {
    const page = addContentSecurityPolicy(
      '<head><META CHARSET=utf-8><title>t</title></head>',
    );

    expect(page).toMatch(
      /^<head><META CHARSET=utf-8>\n {4}<meta http-equiv="Content-Security-Policy"/,
    );
  });

  test('refuses a page without character encoding, with what to fix', () => {
    expect(() => addContentSecurityPolicy('<html><head></head></html>')).toThrow(
      'Cannot add the Content Security Policy: index.html has no <meta charset> element',
    );
  });
});

describe('contentSecurityPolicyPlugin', () => {
  test('applies to builds only, so that the development server serves no policy', () => {
    expect(contentSecurityPolicyPlugin().apply).toBe('build');
  });

  test('transforms the entry page with addContentSecurityPolicy', () => {
    expect(contentSecurityPolicyPlugin().transformIndexHtml).toBe(
      addContentSecurityPolicy,
    );
  });
});
