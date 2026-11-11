/**
 * Unit tests of the file exchange helpers: file names built from scene names (without
 * the Unicode format characters that could disguise an extension), the download link
 * with the delayed release of its address, and the outcome of the file picker.
 */
import { afterEach, expect, test, vi } from 'vitest';

import {
  DOWNLOAD_URL_REVOKE_DELAY_MS,
  downloadFile,
  pickFile,
  sceneFileName,
} from './file-transfer';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  ['Maison de pêcheur', 'Maison de pêcheur.voxstudio'],
  ['a/b\\c:d*e?f"g<h>i|j', 'a-b-c-d-e-f-g-h-i-j.voxstudio'],
  ['  .cachée.  ', 'cachée.voxstudio'],
  ['tab\tulation', 'tab-ulation.voxstudio'],
  ['...', 'scene.voxstudio'],
  // An empty name follows the rule of scene names: it is the default scene name.
  ['', 'Scène sans titre.voxstudio'],
  // Stored as "photo", right-to-left override, "gpj.exe": it would display "photoexe.jpg".
  ['photo‮gpj.exe', 'photogpj.exe.voxstudio'],
  ['Pha​re﻿ du⁦ port⁩', 'Phare du port.voxstudio'],
  ['‮...​', 'scene.voxstudio'],
])('the scene "%s" is saved as "%s"', (sceneName, fileName) => {
  expect(sceneFileName(sceneName, '.voxstudio')).toBe(fileName);
});

test('downloadFile clicks a link carrying the file name and its content', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let downloaded: Blob | undefined;
  const revoked: string[] = [];
  vi.stubGlobal('URL', {
    createObjectURL: (blob: Blob) => {
      downloaded = blob;
      return 'blob:test';
    },
    revokeObjectURL: (url: string) => revoked.push(url),
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => undefined);

  downloadFile('{"a":1}', 'maison.voxstudio', 'application/json');

  const clicked: unknown = click.mock.contexts[0];
  if (!(clicked instanceof HTMLAnchorElement)) throw new Error('No link was clicked.');
  expect(clicked.download).toBe('maison.voxstudio');
  expect(clicked.getAttribute('href')).toBe('blob:test');
  expect(downloaded?.type).toBe('application/json');
  expect(await downloaded?.text()).toBe('{"a":1}');
});

test('downloadFile releases the address of the content after a delay, not at the click', () => {
  // Regression: released right after the click, the download could fail in the browsers
  // that fetch the content later (Firefox, Safari).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const revoked: string[] = [];
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:test',
    revokeObjectURL: (url: string) => revoked.push(url),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

  downloadFile('{"a":1}', 'maison.voxstudio', 'application/json');

  expect(revoked).toEqual([]);
  vi.advanceTimersByTime(DOWNLOAD_URL_REVOKE_DELAY_MS - 1);
  expect(revoked).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(revoked).toEqual(['blob:test']);
});

/** Makes the next file picker opened by the page answer through its hidden input. */
function onPickerOpened(answer: (input: HTMLInputElement) => void): void {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(
    this: HTMLInputElement,
  ) {
    answer(this);
  });
}

test('pickFile resolves with the chosen file and removes its input', async () => {
  const file = new File(['content'], 'maison.voxstudio');
  onPickerOpened((input) => {
    expect(input.accept).toBe('.voxstudio');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
  });

  expect(await pickFile('.voxstudio')).toBe(file);
  expect(document.querySelector('input[type="file"]')).toBeNull();
});

test('pickFile resolves with null when the picker is cancelled', async () => {
  onPickerOpened((input) => {
    input.dispatchEvent(new Event('cancel'));
  });

  expect(await pickFile('.vox')).toBeNull();
  expect(document.querySelector('input[type="file"]')).toBeNull();
});
