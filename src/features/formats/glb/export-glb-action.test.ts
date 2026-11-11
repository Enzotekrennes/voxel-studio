/**
 * Unit tests of the `.glb` export action: download of the generated file with its name
 * and its message, delayed release of the download address, and refusal of an empty
 * scene without any file.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearToasts, toast } from '../../../components/ui';
import { createScene } from '../../scene';
import { DOWNLOAD_URL_REVOKE_DELAY_MS } from '../../storage';

import { exportGlb } from './export-glb-action';
import { createThreeStepsScene, parseGlb } from './test-support';

/** What the browser was asked to download. */
interface Download {
  readonly fileName: string;
  readonly blob: Blob;
}

let downloads: Download[];
let revokedUrls: string[];

beforeEach(() => {
  downloads = [];
  revokedUrls = [];
  // The address of a download is released after a delay, driven by hand here.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const blobs = new Map<string, Blob>();
  // jsdom implements neither object URLs nor navigation on link clicks.
  vi.stubGlobal('URL', {
    createObjectURL: (blob: Blob): string => {
      const url = `blob:test/${String(blobs.size + 1)}`;
      blobs.set(url, blob);
      return url;
    },
    revokeObjectURL: (url: string): void => {
      revokedUrls.push(url);
    },
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const blob = blobs.get(this.getAttribute('href') ?? '');
    if (blob !== undefined) downloads.push({ fileName: this.download, blob });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearToasts();
});

describe('exportGlb', () => {
  test('downloads a file named after the scene, with one node per step, and announces it', async () => {
    const success = vi.spyOn(toast, 'success');
    const scene = createThreeStepsScene();
    scene.name = 'Phare';

    await exportGlb({ scene, engine: null });

    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.fileName).toBe('Phare.glb');
    expect(downloads[0]?.blob.type).toBe('model/gltf-binary');
    // The address is released later, once every browser has fetched the content.
    expect(revokedUrls).toEqual([]);
    vi.advanceTimersByTime(DOWNLOAD_URL_REVOKE_DELAY_MS);
    expect(revokedUrls).toEqual(['blob:test/1']);
    const data = await downloads[0]?.blob.arrayBuffer();
    if (data === undefined) throw new Error('No downloaded data.');
    expect(parseGlb(data).json.nodes?.map((node) => node.name)).toEqual([
      'step_0001',
      'step_0002',
      'step_0003',
    ]);
    expect(success).toHaveBeenCalledExactlyOnceWith('Phare.glb exporté · 3 étapes');
  });

  test('uses the singular for a single step', async () => {
    const success = vi.spyOn(toast, 'success');
    const scene = createScene({ x: 4, y: 4, z: 4 }, 'Tour');
    scene.grid.setVoxel(0, 0, 0, 1, 1);

    await exportGlb({ scene, engine: null });

    expect(success).toHaveBeenCalledExactlyOnceWith('Tour.glb exporté · 1 étape');
  });

  test('characters refused in file names are replaced in the name of the file', async () => {
    const scene = createScene({ x: 4, y: 4, z: 4 }, 'Phare: essai 1/2');
    scene.grid.setVoxel(0, 0, 0, 1, 1);

    await exportGlb({ scene, engine: null });

    expect(downloads[0]?.fileName).toBe('Phare- essai 1-2.glb');
  });

  test('an empty scene produces no file and says so', async () => {
    const info = vi.spyOn(toast, 'info');
    const success = vi.spyOn(toast, 'success');

    await exportGlb({ scene: createScene({ x: 8, y: 8, z: 8 }), engine: null });

    expect(downloads).toHaveLength(0);
    expect(info).toHaveBeenCalledExactlyOnceWith('La scène est vide : rien à exporter.');
    expect(success).not.toHaveBeenCalled();
  });
});
