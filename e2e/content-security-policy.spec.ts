/**
 * End-to-end tests of the Content Security Policy of the production build
 * (`src/lib/content-security-policy.ts`), on the two builds served by the Playwright
 * configuration (at the root, and under "/voxel-studio/"): the served page declares the
 * expected policy before anything it governs, a whole editing session triggers no
 * refusal, and injected code and styles are refused. A last test reads the page of the
 * development server, which must carry no policy.
 *
 * The expected policy is written here a second time on purpose: loosening the policy of
 * the application must be a decision taken in both places.
 *
 * Service workers are blocked here as in the rest of the suite; the policy with the
 * service worker, online and offline, is watched in `offline.spec.ts`.
 */
import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';
import { createServer } from 'vite';

import {
  answerConfirmations,
  exportGlbFile,
  expectFooter,
  message,
  openFile,
  readAutosave,
  saveAndRead,
} from './acceptance-support';
import { watchPolicyViolations } from './content-security-policy-support';
import { clickAndLeave, countDistinctColors, viewportPoints } from './support';

/** Port of the main preview server; the build for the sub-path is on the next one. */
const PORT = Number(process.env.E2E_PORT ?? 4173);

/** The two builds served by the Playwright configuration. */
const SITES = [
  { name: 'root', url: `http://localhost:${String(PORT)}/` },
  { name: 'sub-path', url: `http://localhost:${String(PORT + 1)}/voxel-studio/` },
] as const;

/** The policy the published page must declare: each directive and its sources. */
const EXPECTED_POLICY: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'"],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'connect-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

/** The element that declares the policy, with its `content` attribute captured. */
const POLICY_ELEMENT_PATTERN =
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/g;

/** First eight bytes of every PNG file. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Splits the text of a policy into its directives.
 *
 * @param policy - Policy as written in the page: `directive source; directive source`.
 * @returns The sources of each directive, by directive name.
 */
function parsePolicy(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .map(([name = '', ...sources]) => [name, sources]),
  );
}

for (const site of SITES) {
  test.describe(`${site.name} build`, () => {
    test('the served page declares the policy before any script or stylesheet', async ({
      request,
    }) => {
      const response = await request.get(site.url);
      expect(response.ok()).toBe(true);
      const html = await response.text();

      const [element, ...others] = [...html.matchAll(POLICY_ELEMENT_PATTERN)];
      expect(others).toEqual([]);
      expect(parsePolicy(element?.[1] ?? '')).toEqual(EXPECTED_POLICY);

      // A policy only governs what follows it in the page.
      const firstLoadedElement = html.search(/<(script|link|style)\b/i);
      expect(firstLoadedElement).toBeGreaterThan(-1);
      expect(element?.index).toBeLessThan(firstLoadedElement);
      // Nothing inline for the policy to refuse: every script is a file, and the page has
      // neither style element, style attribute nor event handler attribute.
      for (const [script] of html.matchAll(/<script\b[^>]*>/gi)) {
        expect(script).toMatch(/\ssrc="/);
      }
      expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=/i);
    });

    test('a whole editing session triggers no refusal', async ({ page }) => {
      const violations = await watchPolicyViolations(page);
      const pageErrors: Error[] = [];
      page.on('pageerror', (error) => pageErrors.push(error));
      answerConfirmations(page, 'accept');

      // Opening: scripts, stylesheet, icon, web manifest.
      await page.goto(site.url);
      const canvas = page.locator('canvas');
      await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
      const { center, away } = await viewportPoints(canvas);

      // Laying voxels on two steps.
      await clickAndLeave(page, center, away);
      await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
      await page.keyboard.press('n');
      await clickAndLeave(page, center, away);
      await expectFooter(page, 'Étape 2 / 2 · 2 voxels');

      // Maquette preview, and a PNG capture of it.
      const preview = page.getByRole('switch', { name: 'Aperçu maquette' });
      await preview.click();
      await expect(preview).toHaveAttribute('aria-checked', 'true');
      const capturing = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Capture PNG' }).click();
      const capture = await readFile(await (await capturing).path());
      expect(capture.subarray(0, PNG_SIGNATURE.length)).toEqual(PNG_SIGNATURE);
      await preview.click();
      await expect(preview).toHaveAttribute('aria-checked', 'false');

      // Export to `.glb`.
      const glb = await exportGlbFile(page);
      expect(glb.bytes.subarray(0, 4).toString('latin1')).toBe('glTF');

      // Saving the project, then opening the file over a changed scene: the document is
      // validated by its schema.
      const saved = await saveAndRead(page);
      expect(saved.project.voxels).toHaveLength(2);
      await clickAndLeave(page, center, away);
      await expectFooter(page, 'Étape 2 / 2 · 3 voxels');
      await openFile(page, saved.path);
      await expect(message(page, 'status', 'ouvert.')).toHaveCount(1);
      await expectFooter(page, 'Étape 2 / 2 · 2 voxels');

      // New scene: the form of the dialog is handled by script, never sent.
      await page.keyboard.press('Control+Alt+n');
      const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
      await dialog.getByRole('button', { name: 'Créer la scène' }).click();
      await expect(dialog).toBeHidden();
      await expectFooter(page, 'Étape 1 / 1 · 0 voxel');

      // Reloading: the automatic save is read back and validated by its schema.
      await clickAndLeave(page, center, away);
      await expectFooter(page, 'Étape 1 / 1 · 1 voxel');
      await expect
        .poll(async () => (await readAutosave(page))?.project.voxels.length)
        .toBe(1);
      await page.reload();
      await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
      await expectFooter(page, 'Étape 1 / 1 · 1 voxel');

      expect(pageErrors).toEqual([]);
      expect(violations).toEqual({ events: [], consoleLines: [] });
    });

    test('injected scripts, event handlers, evaluated code and styles are refused', async ({
      page,
    }) => {
      const violations = await watchPolicyViolations(page);
      await page.goto(site.url);
      await expect(page.getByRole('contentinfo')).toContainText('Étape 1 / 1');

      const outcome = await page.evaluate(async () => {
        const root = document.documentElement;

        const script = document.createElement('script');
        script.textContent = 'document.documentElement.dataset.injectedScript = "ran";';
        document.body.append(script);

        const button = document.createElement('button');
        button.setAttribute(
          'onclick',
          'document.documentElement.dataset.injectedHandler = "ran";',
        );
        document.body.append(button);
        button.click();

        // From a timer, as code of the page would: the browser lets the code a test hands
        // it evaluate text whatever the policy, but not what that code schedules.
        const evaluation = await new Promise<string>((resolve) => {
          setTimeout(() => {
            try {
              globalThis.eval('document.documentElement.dataset.evaluatedCode = "ran";');
              resolve('ran');
            } catch (error) {
              resolve(error instanceof Error ? error.name : 'refused');
            }
          });
        });

        const style = document.createElement('style');
        style.textContent = ':root { --injected-style: applied; }';
        document.head.append(style);

        return {
          script: root.dataset.injectedScript ?? 'refused',
          handler: root.dataset.injectedHandler ?? 'refused',
          evaluation,
          evaluatedCode: root.dataset.evaluatedCode ?? 'refused',
          style:
            getComputedStyle(root).getPropertyValue('--injected-style').trim() ||
            'refused',
        };
      });

      expect(outcome).toEqual({
        script: 'refused',
        handler: 'refused',
        evaluation: 'EvalError',
        evaluatedCode: 'refused',
        style: 'refused',
      });
      // Each refusal was reported by the browser, under the directive that made it.
      await expect
        .poll(() =>
          violations.events.map(({ directive, blocked }) => `${directive} ${blocked}`),
        )
        .toEqual([
          'script-src-elem inline',
          'script-src-attr inline',
          'script-src eval',
          'style-src-elem inline',
        ]);
      expect(violations.events.map((violation) => violation.document)).toEqual(
        Array(4).fill(site.url),
      );
    });
  });
}

test('the page of the development server carries no policy', async () => {
  // The development server as `pnpm dev` configures it, without opening any port: only
  // its transformation of the entry page is asked for. Nothing is optimized or cached.
  const server = await createServer({
    server: { middlewareMode: true, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: 'silent',
  });
  try {
    const html = await server.transformIndexHtml(
      '/',
      await readFile('index.html', 'utf8'),
    );
    expect(html).not.toContain('Content-Security-Policy');
    // Why it must not: this page runs an inline script, which the policy would refuse.
    expect(html).toMatch(/<script type="module">\s*\S/);
  } finally {
    await server.close();
  }
});
