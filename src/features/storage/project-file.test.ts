/**
 * Unit tests of the `.voxstudio` project file: identical round trip (voxels, colors,
 * steps, palette, name), every kind of invalid file refused with its error code, and
 * the size and duration of a 200 000-voxel scene.
 */
import { describe, expect, test } from 'vitest';

import { createScene, setSceneSteps, type FilledVoxel, type Scene } from '../scene';

import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_VERSION,
  parseProject,
  serializeProject,
  type ProjectFileErrorCode,
} from './project-file';

/** Voxels of a scene, sorted by position so that two scenes can be compared. */
function sortedVoxels(scene: Scene): FilledVoxel[] {
  const { grid } = scene;
  return [...grid.filledVoxels()].sort(
    (a, b) => grid.voxelIndex(a.x, a.y, a.z) - grid.voxelIndex(b.x, b.y, b.z),
  );
}

/** Reads a project expected to be valid. */
function readValid(text: string): Scene {
  const result = parseProject(text);
  if (!result.ok) throw new Error(`Unexpected refusal: ${result.error.detail}`);
  return result.scene;
}

/** Error code of a project expected to be refused. */
function refusalCode(text: string): ProjectFileErrorCode | undefined {
  const result = parseProject(text);
  return result.ok ? undefined : result.error.code;
}

/** Encodes voxel records `[x, y, z, color, step]` as the base64 of the file format. */
function encodeRecords(records: readonly (readonly number[])[]): string {
  const bytes = records.flatMap(([x = 0, y = 0, z = 0, color = 0, step = 0]) => [
    x,
    y,
    z,
    color,
    step & 0xff,
    step >> 8,
  ]);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * A valid 4 × 4 × 4 project document with 2 steps and one voxel, as a plain object, with
 * some fields replaced.
 *
 * @param overrides - Fields to replace or add.
 * @returns The JSON text of the document.
 */
function documentWith(overrides: Record<string, unknown>): string {
  const scene = createScene({ x: 4, y: 4, z: 4 }, 'Test');
  setSceneSteps(scene, 2, 2);
  scene.grid.setVoxel(1, 2, 3, 7, 1);
  const document: unknown = JSON.parse(serializeProject(scene));
  return JSON.stringify({ ...(document as Record<string, unknown>), ...overrides });
}

describe('round trip', () => {
  test('gives back the name, size, palette, step counters and voxels', () => {
    const scene = createScene({ x: 40, y: 3, z: 256 }, 'Maison de pêcheur');
    setSceneSteps(scene, 3, 3);
    scene.palette.setColor(1, { r: 1, g: 2, b: 3, a: 4 });
    scene.palette.setColor(255, { r: 250, g: 128, b: 0, a: 255 });
    scene.grid.setVoxel(0, 0, 0, 1, 1);
    scene.grid.setVoxel(39, 2, 255, 255, 3);
    scene.grid.setVoxel(33, 1, 64, 42, 2);

    const restored = readValid(serializeProject(scene));

    expect(restored.name).toBe('Maison de pêcheur');
    expect(restored.grid.size).toEqual({ x: 40, y: 3, z: 256 });
    expect(restored.currentStep).toBe(3);
    expect(restored.stepCount).toBe(3);
    expect(sortedVoxels(restored)).toEqual(sortedVoxels(scene));
    for (let index = 1; index <= 255; index += 1) {
      expect(restored.palette.getColor(index)).toEqual(scene.palette.getColor(index));
    }
  });

  test('keeps a step above 255, stored on two bytes', () => {
    const scene = createScene({ x: 2, y: 2, z: 2 });
    setSceneSteps(scene, 65535, 65535);
    scene.grid.setVoxel(1, 1, 1, 9, 65535);
    scene.grid.setVoxel(0, 0, 0, 9, 256);

    expect(sortedVoxels(readValid(serializeProject(scene)))).toEqual(sortedVoxels(scene));
  });

  test('a file whose current step is before its last step opens on the last step', () => {
    // Regression: such a file used to send the voxels laid next into the earlier step.
    const restored = readValid(documentWith({ currentStep: 1, stepCount: 2 }));

    expect(restored.currentStep).toBe(2);
    expect(restored.stepCount).toBe(2);
  });

  test('an empty scene gives an empty scene', () => {
    const restored = readValid(serializeProject(createScene({ x: 32, y: 32, z: 32 })));

    expect(restored.grid.voxelCount).toBe(0);
    expect(restored.stepCount).toBe(1);
  });

  test('writes the documented fields', () => {
    const document: unknown = JSON.parse(documentWith({}));

    expect(document).toEqual({
      version: PROJECT_FILE_VERSION,
      name: 'Test',
      size: { x: 4, y: 4, z: 4 },
      palette: expect.any(Array) as unknown,
      currentStep: 2,
      stepCount: 2,
      voxels: encodeRecords([[1, 2, 3, 7, 1]]),
    });
  });

  test('a file without name takes the default scene name', () => {
    expect(readValid(documentWith({ name: undefined })).name).toBe('Scène sans titre');
  });

  test('a scene of 200 000 voxels is written and read back', () => {
    const scene = createScene({ x: 100, y: 20, z: 100 });
    setSceneSteps(scene, 20, 20);
    for (let y = 0; y < 20; y += 1) {
      for (let z = 0; z < 100; z += 1) {
        for (let x = 0; x < 100; x += 1) {
          scene.grid.setVoxel(x, y, z, 1 + ((x + z) % 255), y + 1);
        }
      }
    }
    expect(scene.grid.voxelCount).toBe(200_000);

    const writeStart = performance.now();
    const text = serializeProject(scene);
    const writeMs = performance.now() - writeStart;
    const readStart = performance.now();
    const restored = readValid(text);
    const readMs = performance.now() - readStart;
    console.info(
      `200 000 voxels: ${String(text.length)} bytes, written in ${writeMs.toFixed(0)} ms, read in ${readMs.toFixed(0)} ms.`,
    );

    expect(restored.grid.voxelCount).toBe(200_000);
    expect(restored.grid.getVoxel(99, 19, 99)).toEqual(scene.grid.getVoxel(99, 19, 99));
    expect(restored.grid.getVoxel(13, 7, 58)).toEqual(scene.grid.getVoxel(13, 7, 58));
    // 6 bytes per voxel, one third more in base64, plus the palette and the envelope.
    expect(text.length).toBeLessThan(1_700_000);
    // Generous bounds: the automatic save runs this after each pause in editing.
    expect(writeMs).toBeLessThan(1000);
    expect(readMs).toBeLessThan(2000);
  });
});

describe('refused files', () => {
  const palette = (length: number, value: number): number[] =>
    new Array<number>(length).fill(value);

  test.each<[string, string, ProjectFileErrorCode]>([
    ['text that is not JSON', 'VOX 150', 'INVALID_JSON'],
    ['truncated JSON', documentWith({}).slice(0, 50), 'INVALID_JSON'],
    ['a JSON array', '[1, 2]', 'INVALID_STRUCTURE'],
    ['a JSON object of another kind', '{"asset":{"version":"2.0"}}', 'INVALID_STRUCTURE'],
    ['a missing field', documentWith({ voxels: undefined }), 'INVALID_STRUCTURE'],
    ['a later version', documentWith({ version: 2 }), 'UNSUPPORTED_VERSION'],
    [
      'a version of the wrong type',
      documentWith({ version: '1' }),
      'UNSUPPORTED_VERSION',
    ],
    ['a size of 0', documentWith({ size: { x: 0, y: 4, z: 4 } }), 'INVALID_SIZE'],
    ['a size of 257', documentWith({ size: { x: 4, y: 257, z: 4 } }), 'INVALID_SIZE'],
    ['a fractional size', documentWith({ size: { x: 4, y: 4, z: 1.5 } }), 'INVALID_SIZE'],
    ['a missing axis', documentWith({ size: { x: 4, y: 4 } }), 'INVALID_SIZE'],
    ['a short palette', documentWith({ palette: palette(1016, 0) }), 'INVALID_PALETTE'],
    ['a long palette', documentWith({ palette: palette(1024, 0) }), 'INVALID_PALETTE'],
    [
      'a channel of 256',
      documentWith({ palette: palette(1020, 256) }),
      'INVALID_PALETTE',
    ],
    ['a channel of -1', documentWith({ palette: palette(1020, -1) }), 'INVALID_PALETTE'],
    ['a step count of 0', documentWith({ stepCount: 0 }), 'INVALID_STEPS'],
    ['a step count of 65536', documentWith({ stepCount: 65536 }), 'INVALID_STEPS'],
    ['a current step after the last', documentWith({ currentStep: 3 }), 'INVALID_STEPS'],
    ['a current step of 0', documentWith({ currentStep: 0 }), 'INVALID_STEPS'],
    ['characters outside base64', documentWith({ voxels: 'AQID*wEA' }), 'INVALID_BASE64'],
    ['base64 with white space', documentWith({ voxels: 'AQID BwEA' }), 'INVALID_BASE64'],
    ['base64 without padding', documentWith({ voxels: 'AQIDBwE' }), 'INVALID_BASE64'],
    [
      'a truncated voxel record',
      documentWith({ voxels: btoa('\u0001\u0002\u0003\u0007\u0001') }),
      'INVALID_VOXEL_DATA_LENGTH',
    ],
    [
      'a voxel outside the grid',
      documentWith({ voxels: encodeRecords([[4, 0, 0, 7, 1]]) }),
      'VOXEL_OUT_OF_BOUNDS',
    ],
    [
      'a voxel of color 0',
      documentWith({ voxels: encodeRecords([[0, 0, 0, 0, 1]]) }),
      'INVALID_VOXEL_COLOR',
    ],
    [
      'a voxel of step 0',
      documentWith({ voxels: encodeRecords([[0, 0, 0, 7, 0]]) }),
      'INVALID_VOXEL_STEP',
    ],
    [
      'a voxel after the last step',
      documentWith({ voxels: encodeRecords([[0, 0, 0, 7, 3]]) }),
      'INVALID_VOXEL_STEP',
    ],
    [
      'two voxels at the same position',
      documentWith({
        voxels: encodeRecords([
          [1, 1, 1, 7, 1],
          [0, 0, 0, 7, 1],
          [1, 1, 1, 8, 2],
        ]),
      }),
      'DUPLICATE_VOXEL',
    ],
  ])('%s is refused', (_case, text, code) => {
    expect(refusalCode(text)).toBe(code);
  });

  test('a text longer than the size limit is refused without being parsed', () => {
    // Valid JSON, so that only the size check can refuse it.
    const text = `"${'a'.repeat(MAX_PROJECT_FILE_BYTES)}"`;

    expect(refusalCode(text)).toBe('FILE_TOO_LARGE');
  });

  test('the size limit lets a completely filled 256³ scene through', () => {
    const fullGridBase64Bytes = ((256 ** 3 * 6) / 3) * 4;

    expect(MAX_PROJECT_FILE_BYTES).toBeGreaterThan(fullGridBase64Bytes);
    expect(MAX_PROJECT_FILE_BYTES).toBeLessThan(fullGridBase64Bytes * 1.01);
  });

  test('a refusal explains itself in its technical detail', () => {
    const result = parseProject(
      documentWith({ voxels: encodeRecords([[4, 0, 0, 7, 1]]) }),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'VOXEL_OUT_OF_BOUNDS',
        detail: 'Voxel record 0 at (4, 0, 0) is outside the 4x4x4 grid.',
      },
    });
  });
});
