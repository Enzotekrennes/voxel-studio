/**
 * Unit tests of the grid size check of the "Nouvelle scène" dialog.
 */
import { describe, expect, test } from 'vitest';

import { checkAxisSize } from './scene-size';

describe('checkAxisSize', () => {
  test.each([
    ['1', 1],
    ['32', 32],
    ['256', 256],
    [' 64 ', 64],
  ])('accepts %j as %d', (text, value) => {
    expect(checkAxisSize(text)).toEqual({ ok: true, value });
  });

  test.each([
    ['0', 'Entre 1 et 256.'],
    ['300', 'Entre 1 et 256.'],
    ['257', 'Entre 1 et 256.'],
    ['-4', 'Entre 1 et 256.'],
    ['', 'Saisissez une taille.'],
    ['   ', 'Saisissez une taille.'],
    ['1.5', 'Saisissez un nombre entier.'],
    ['1e2', 'Saisissez un nombre entier.'],
    ['abc', 'Saisissez un nombre entier.'],
  ])('refuses %j with "%s"', (text, error) => {
    expect(checkAxisSize(text)).toEqual({ ok: false, error });
  });

  test('refuses input the browser could not read, even though its text is empty', () => {
    expect(checkAxisSize('', true)).toEqual({
      ok: false,
      error: 'Saisissez un nombre entier.',
    });
  });
});
