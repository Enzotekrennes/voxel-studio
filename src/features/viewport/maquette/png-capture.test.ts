/**
 * Unit tests of the canvas snapshot: the PNG file the browser encodes is handed back,
 * and a canvas the browser cannot encode is reported. The test DOM encodes nothing, so
 * `toBlob` is replaced.
 */
import { afterEach, expect, test, vi } from 'vitest';

import { snapshotCanvasAsPng } from './png-capture';

afterEach(() => {
  vi.restoreAllMocks();
});

test('asks the browser for a PNG and resolves with the file', async () => {
  const file = new Blob(['png'], { type: 'image/png' });
  const toBlob = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation((callback) => {
      callback(file);
    });
  const canvas = document.createElement('canvas');

  await expect(snapshotCanvasAsPng(canvas)).resolves.toBe(file);

  expect(toBlob).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'image/png');
  expect(toBlob.mock.contexts[0]).toBe(canvas);
});

test('the image is requested at once, before the caller draws anything else', () => {
  const toBlob = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(() => undefined);

  void snapshotCanvasAsPng(document.createElement('canvas'));

  // No await happened: the snapshot is taken in the task that called the function.
  expect(toBlob).toHaveBeenCalledOnce();
});

test('rejects with the size of the canvas when the browser cannot encode it', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
    callback(null);
  });
  const canvas = document.createElement('canvas');
  canvas.width = 5000;
  canvas.height = 3000;

  await expect(snapshotCanvasAsPng(canvas)).rejects.toThrow(
    'The browser could not encode the 5000 × 3000 canvas as a PNG image.',
  );
});
