/**
 * End-to-end tests of how the dialogs open, on the production build: the "Raccourcis"
 * dialog, taller than the window, shows its title and the start of its list at every
 * supported window size and stays usable from the keyboard; the "Nouvelle scène" dialog
 * still opens with the focus in its first field.
 */
import { expect, test, type Locator } from '@playwright/test';

import { openEditor } from './support';

/** Window sizes the editor supports, from the smallest to a full HD screen. */
const WINDOW_SIZES = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

/**
 * Checks that a dialog shows its start: nothing scrolled, its title entirely in the
 * window.
 *
 * @param dialog - The open dialog.
 * @param title - Its title, also its accessible name.
 */
async function expectShownFromTheStart(dialog: Locator, title: string): Promise<void> {
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveJSProperty('scrollTop', 0);
  await expect(dialog.getByRole('heading', { name: title })).toBeInViewport({ ratio: 1 });
}

for (const size of WINDOW_SIZES) {
  test(`the shortcut help opens on its title and is read from the keyboard, in a ${String(size.width)} × ${String(size.height)} window`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openEditor(page);
    const opener = page.getByRole('button', { name: 'Raccourcis' });
    const help = page.getByRole('dialog', { name: 'Raccourcis' });
    const close = help.getByRole('button', { name: 'Fermer' });

    await opener.click();
    await expectShownFromTheStart(help, 'Raccourcis');
    await expect(help.getByRole('heading', { name: 'Outils' })).toBeInViewport({
      ratio: 1,
    });
    // The list is taller than the window: its only button is further down. The focus is
    // on the dialog itself, from where the keys scroll it.
    await expect(close).not.toBeInViewport();
    await expect(help).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect
      .poll(() => help.evaluate((dialog) => dialog.scrollTop))
      .toBeGreaterThan(0);

    // Tab reaches the button and brings it into view; Enter closes.
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await expect(close).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(help).toBeHidden();
    await expect(opener).toBeFocused();

    // Opened again from the keyboard, after it was left scrolled to its end.
    await page.keyboard.press('Enter');
    await expectShownFromTheStart(help, 'Raccourcis');
    await expect(help).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test('the new scene dialog opens on its title with the focus in its first field', async ({
  page,
}) => {
  await page.setViewportSize(WINDOW_SIZES[0]);
  await openEditor(page);

  await page.getByRole('button', { name: 'Nouveau' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouvelle scène' });
  await expectShownFromTheStart(dialog, 'Nouvelle scène');
  await expect(dialog.getByLabel('Nom')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Créer la scène' })).toBeInViewport({
    ratio: 1,
  });
});
