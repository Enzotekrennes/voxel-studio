/**
 * End-to-end regression test of the switch of the maquette preview while the 3D view is
 * down, on the production build, through the editor interface: the browser refuses the
 * graphics context of the viewport, so the message "La vue 3D n'a pas pu démarrer" takes
 * its place. The switch must then be off and disabled, with its reason, instead of
 * turning on with nothing to show; once "Réessayer" starts the view, it works again.
 * The preview that cannot run on a viewport that did start is tested in
 * `maquette.spec.ts`, `maquette-fallback.spec.ts` and `acceptance-f9.spec.ts`.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { addPageStyles, countDistinctColors, expectCanvas } from './support';

/**
 * Time allowed to the test, in milliseconds: the default configuration runs Chromium
 * with a software renderer, where the first frames of the preview take a while.
 */
const VIEWPORT_DOWN_TEST_TIMEOUT_MS = 120_000;

/** Name of the page flag that lets the viewport get its graphics context again. */
const CONTEXT_ALLOWED_FLAG = 'viewportContextAllowed';

/**
 * Makes the browser refuse a WebGL 2 context to every canvas shown in the page, until a
 * flag is set on the window: the editor finds WebGL 2 available (its check uses a scratch
 * canvas, never shown), then fails to start its 3D view. Serialized into the page before
 * the application starts: it cannot use anything defined outside its own body.
 *
 * @param flag - Name of the window property that, once `true`, lifts the refusal.
 */
function refuseViewportContext(flag: string): void {
  const original: unknown = Reflect.get(HTMLCanvasElement.prototype, 'getContext');
  if (typeof original !== 'function') return;
  Reflect.set(
    HTMLCanvasElement.prototype,
    'getContext',
    function (this: HTMLCanvasElement, type: string, ...rest: unknown[]): unknown {
      const allowed = Reflect.get(window, flag) === true;
      if (type === 'webgl2' && this.isConnected && !allowed) return null;
      const context: unknown = Reflect.apply(original, this, [type, ...rest]);
      return context;
    },
  );
}

/**
 * The switch of the top bar that shows the maquette preview.
 *
 * @param page - Page of the test.
 * @returns The switch.
 */
function previewSwitch(page: Page): Locator {
  return page.getByRole('switch', { name: 'Aperçu maquette' });
}

test('while the 3D view could not start, the switch of the preview is off and disabled with its reason, and works once the view is started again', async ({
  page,
}) => {
  test.setTimeout(VIEWPORT_DOWN_TEST_TIMEOUT_MS);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(refuseViewportContext, CONTEXT_ALLOWED_FLAG);
  await page.goto('/');

  const failure = page.getByRole('alert').filter({
    hasText: "La vue 3D n'a pas pu démarrer.",
  });
  await expect(failure).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  const toggle = previewSwitch(page);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAttribute('aria-disabled', 'true');
  await expect(toggle).toHaveAccessibleDescription(
    "Aperçu maquette · Indisponible : la vue 3D n'a pas démarré",
  );

  // Asking for the preview, by mouse or keyboard, changes nothing and blames nothing.
  // The switch stays focusable, so the click reaches it; Playwright would otherwise wait
  // for it to be enabled.
  await toggle.click({ force: true });
  await toggle.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(failure).toBeVisible();
  await expect(
    page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: 'Aperçu maquette indisponible' }),
  ).toHaveCount(0);

  // The view starts on the next try: the switch is usable and shows the preview.
  await page.evaluate((flag) => {
    Reflect.set(window, flag, true);
  }, CONTEXT_ALLOWED_FLAG);
  await page.getByRole('button', { name: 'Réessayer' }).click();
  const canvas = page.locator('canvas');
  await expect.poll(() => countDistinctColors(page, canvas)).toBeGreaterThan(200);
  await expect(failure).toHaveCount(0);
  await expect(toggle).not.toHaveAttribute('aria-disabled');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  await addPageStyles(
    page,
    '.viewport-hint, .toast-region { visibility: hidden !important; } canvas { outline: none !important; } .viewport::after { display: none !important; }',
  );
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  await page.mouse.move(box.x + 24, box.y + 24);
  const edit = await canvas.screenshot();
  await toggle.click();
  await page.mouse.move(box.x + 24, box.y + 24);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expectCanvas(canvas, edit, false);
  expect(errors).toEqual([]);
});
