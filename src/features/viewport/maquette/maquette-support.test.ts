/**
 * Unit tests of the capability probe of the maquette preview and of the sentences that
 * tell the user why the preview is unavailable.
 */
import type { WebGLRenderer } from 'three';
import { describe, expect, test } from 'vitest';

import {
  MAQUETTE_AVAILABLE,
  maquetteUnavailableMessage,
  maquetteUnavailableReasonText,
  maquetteUnavailableStatement,
  probeMaquetteSupport,
  readMaquetteCapabilities,
} from './maquette-support';

describe('probeMaquetteSupport', () => {
  test.each([
    { colorBufferFloat: true, colorBufferHalfFloat: true },
    { colorBufferFloat: true, colorBufferHalfFloat: false },
    { colorBufferFloat: false, colorBufferHalfFloat: true },
  ])('the preview is available when the context draws into float images: %o', (caps) => {
    expect(probeMaquetteSupport(caps)).toEqual({ available: true });
    expect(probeMaquetteSupport(caps)).toBe(MAQUETTE_AVAILABLE);
  });

  test('the preview is unavailable, with the reason, when it draws into none', () => {
    expect(
      probeMaquetteSupport({ colorBufferFloat: false, colorBufferHalfFloat: false }),
    ).toEqual({ available: false, reason: 'float-render-target-unsupported' });
  });
});

describe('readMaquetteCapabilities', () => {
  /**
   * Builds the part of a renderer the reader looks at.
   *
   * @param supported - Names of the WebGL extensions the context has.
   * @returns The stand-in renderer.
   */
  function rendererWith(supported: readonly string[]): WebGLRenderer {
    // Only `extensions.has` is read; a real renderer needs WebGL, absent from unit tests.
    return {
      extensions: { has: (name: string) => supported.includes(name) },
    } as unknown as WebGLRenderer;
  }

  test('reads the two float color buffer extensions', () => {
    expect(
      readMaquetteCapabilities(
        rendererWith(['EXT_color_buffer_float', 'OES_texture_float_linear']),
      ),
    ).toEqual({ colorBufferFloat: true, colorBufferHalfFloat: false });
    expect(
      readMaquetteCapabilities(rendererWith(['EXT_color_buffer_half_float'])),
    ).toEqual({ colorBufferFloat: false, colorBufferHalfFloat: true });
  });

  test('a context without them cannot run the preview', () => {
    expect(probeMaquetteSupport(readMaquetteCapabilities(rendererWith([])))).toEqual({
      available: false,
      reason: 'float-render-target-unsupported',
    });
  });
});

describe('sentences shown to the user', () => {
  test('the message says what is unavailable, why, and that editing goes on', () => {
    expect(maquetteUnavailableMessage('float-render-target-unsupported')).toBe(
      'Aperçu maquette indisponible : cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision. Le mode édition reste utilisable.',
    );
    expect(maquetteUnavailableMessage('initialization-failed')).toBe(
      "Aperçu maquette indisponible : l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur. Le mode édition reste utilisable.",
    );
    expect(maquetteUnavailableMessage('drawing-failed')).toBe(
      "Aperçu maquette indisponible : l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur. Le mode édition reste utilisable.",
    );
  });

  test('the statement is the message without what still works, to be completed', () => {
    expect(maquetteUnavailableStatement('initialization-failed')).toBe(
      "Aperçu maquette indisponible : l'aperçu n'a pas pu démarrer sur cette carte graphique ou ce navigateur",
    );
  });

  test('the tooltip of the disabled switch gives the reason', () => {
    expect(maquetteUnavailableReasonText('float-render-target-unsupported')).toBe(
      'Indisponible : cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision',
    );
  });
});
