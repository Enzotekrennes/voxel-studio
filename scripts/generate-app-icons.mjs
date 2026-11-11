/**
 * Writes the PNG application icons, `public/icons/app-icon-192.png` and
 * `public/icons/app-icon-512.png`, from the vector icon `public/icons/app-icon.svg`.
 * The web manifest lists them next to the vector icon for the browsers and operating
 * systems that only take bitmap icons.
 *
 * The PNG files are committed. Run this script from the root of the project after any
 * change of the vector icon, then commit the result:
 *
 *   node scripts/generate-app-icons.mjs
 *
 * The drawing is rendered by the Chromium that Playwright installs for the end-to-end
 * tests (`pnpm exec playwright install chromium`), so no image library is needed. It is
 * not part of the build.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { chromium } from '@playwright/test';

/** Folder of the icons, source and results. */
const ICONS_DIRECTORY = path.join(import.meta.dirname, '..', 'public', 'icons');

/** Sides of the PNG icons, in pixels: the two sizes browsers ask of an installable app. */
const ICON_SIZES = [192, 512];

const drawing = await readFile(path.join(ICONS_DIRECTORY, 'app-icon.svg'), 'utf8');
const browser = await chromium.launch();
try {
  for (const size of ICON_SIZES) {
    const side = String(size);
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<style>html, body { margin: 0; } svg { display: block; width: ${side}px; height: ${side}px; }</style>${drawing}`,
    );
    const file = path.join(ICONS_DIRECTORY, `app-icon-${side}.png`);
    await page.screenshot({ path: file });
    await page.close();
    process.stdout.write(`Wrote ${path.relative(process.cwd(), file)}\n`);
  }
} finally {
  await browser.close();
}
