/**
 * Unit tests of the "Capture PNG" file action against a stand-in viewport: download of
 * the captured image under the name of the scene with its message, the scale asked for,
 * the capture in editing rendering when the maquette preview cannot run, and the cases
 * where nothing is downloaded.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../../components/ui';
import { createScene } from '../../scene';

import {
  capturePng,
  createCapturePngAction,
  type PngCaptureSource,
} from './capture-png-action';
import type { MaquetteAvailability } from './maquette-support';
import type { PngCapture } from './png-capture';
import { createRenderModeStore, renderModeStore } from './render-mode-store';

/** What the browser was asked to download. */
interface Download {
  readonly fileName: string;
  readonly blob: Blob;
}

let downloads: Download[];

beforeEach(() => {
  downloads = [];
  const blobs = new Map<string, Blob>();
  // jsdom implements neither object URLs nor navigation on link clicks.
  vi.stubGlobal('URL', {
    createObjectURL: (blob: Blob): string => {
      const url = `blob:test/${String(blobs.size + 1)}`;
      blobs.set(url, blob);
      return url;
    },
    revokeObjectURL: (): void => undefined,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const blob = blobs.get(this.getAttribute('href') ?? '');
    if (blob !== undefined) downloads.push({ fileName: this.download, blob });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearToasts();
});

/**
 * Creates a stand-in viewport whose capture gives a fixed image.
 *
 * @param capture - Size and rendering of the captured image; a 928 × 656 maquette
 *   rendering by default.
 * @param availability - What the viewport answers about the maquette preview after the
 *   capture; available by default.
 * @returns The viewport and the spy on its capture.
 */
function createEngine(
  capture: Partial<Omit<PngCapture, 'blob'>> = {},
  availability: MaquetteAvailability = { available: true },
): {
  engine: PngCaptureSource;
  capture: ReturnType<typeof vi.fn<PngCaptureSource['capturePng']>>;
} {
  const captureSpy = vi.fn<PngCaptureSource['capturePng']>(() =>
    Promise.resolve({
      blob: new Blob(['image-bytes'], { type: 'image/png' }),
      width: 928,
      height: 656,
      rendering: 'maquette',
      ...capture,
    }),
  );
  return {
    engine: { maquetteAvailability: availability, capturePng: captureSpy },
    capture: captureSpy,
  };
}

describe('capturePng', () => {
  test('downloads a PNG named after the scene and announces its size in pixels', async () => {
    const success = vi.spyOn(toast, 'success');
    const scene = createScene({ x: 8, y: 8, z: 8 }, 'Phare');
    const { engine, capture } = createEngine();

    await capturePng({ scene, engine });

    expect(capture).toHaveBeenCalledExactlyOnceWith(1);
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.fileName).toBe('Phare.png');
    expect(downloads[0]?.blob.type).toBe('image/png');
    expect(await downloads[0]?.blob.text()).toBe('image-bytes');
    expect(success).toHaveBeenCalledExactlyOnceWith(
      '« Phare.png » capturé · 928 × 656 px',
    );
    expect(renderModeStore.getState().availability).toEqual({ available: true });
  });

  test('characters refused in file names are replaced in the name of the file', async () => {
    const scene = createScene({ x: 8, y: 8, z: 8 }, 'Phare: essai 1/2');

    await capturePng({ scene, engine: createEngine().engine });

    expect(downloads[0]?.fileName).toBe('Phare- essai 1-2.png');
  });

  test('without a viewport, nothing is downloaded and a message says why', async () => {
    const error = vi.spyOn(toast, 'error');

    await capturePng({ scene: createScene({ x: 8, y: 8, z: 8 }), engine: null });

    expect(downloads).toHaveLength(0);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      "Capture impossible : la vue 3D n'est pas prête. Réessayez ; si le problème persiste, rechargez la page.",
    );
  });

  test('a capture that fails rejects, without download nor success message', async () => {
    const success = vi.spyOn(toast, 'success');
    const engine: PngCaptureSource = {
      maquetteAvailability: { available: true },
      capturePng: () => Promise.reject(new Error('The browser could not encode it.')),
    };

    await expect(
      capturePng({ scene: createScene({ x: 8, y: 8, z: 8 }), engine }),
    ).rejects.toThrow('The browser could not encode it.');

    expect(downloads).toHaveLength(0);
    expect(success).not.toHaveBeenCalled();
  });
});

describe('createCapturePngAction', () => {
  test('captures at the scale it was created for', async () => {
    const success = vi.spyOn(toast, 'success');
    const scene = createScene({ x: 8, y: 8, z: 8 }, 'Phare');
    const { engine, capture } = createEngine({ width: 1856, height: 1312 });

    await createCapturePngAction(2)({ scene, engine });

    expect(capture).toHaveBeenCalledExactlyOnceWith(2);
    expect(success).toHaveBeenCalledExactlyOnceWith(
      '« Phare.png » capturé · 1856 × 1312 px',
    );
  });

  test('when the maquette preview cannot run, the image is the editing view and a warning says so', async () => {
    const warning = vi.spyOn(toast, 'warning');
    const success = vi.spyOn(toast, 'success');
    const store = createRenderModeStore();
    store.getState().setMode('maquette');
    const scene = createScene({ x: 8, y: 8, z: 8 }, 'Phare');
    const { engine } = createEngine(
      { rendering: 'edit' },
      { available: false, reason: 'float-render-target-unsupported' },
    );

    await createCapturePngAction(1, store)({ scene, engine });

    expect(downloads[0]?.fileName).toBe('Phare.png');
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      "« Phare.png » capturé en rendu d'édition · 928 × 656 px. Aperçu maquette indisponible : cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision.",
      { persistent: true },
    );
    expect(success).not.toHaveBeenCalled();
    // The switch of the top bar reads this: off and disabled, with the reason.
    expect(store.getState()).toMatchObject({
      mode: 'edit',
      availability: { available: false, reason: 'float-render-target-unsupported' },
    });
  });
});
