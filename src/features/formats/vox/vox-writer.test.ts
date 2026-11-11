/**
 * Unit tests of the `.vox` writer: the bytes it produces checked against the layout of
 * the specification, the round trip through the reader (positions, colors, palette),
 * the loss of build steps and the refusal of an empty scene.
 */
import { expect, test } from 'vitest';

import { createScene, setSceneSteps, type FilledVoxel, type Scene } from '../../scene';

import { readVox } from './vox-reader';
import { writeVox } from './vox-writer';

/** Voxels of a scene in a stable order, all brought to step 1. */
function voxelsAtStepOne(scene: Scene): FilledVoxel[] {
  return [...scene.grid.filledVoxels()]
    .map((voxel) => ({ ...voxel, step: 1 }))
    .sort((a, b) => a.x - b.x || a.y - b.y || a.z - b.z);
}

/** Bytes of a written file. */
function writtenBytes(scene: Scene): Uint8Array {
  const result = writeVox(scene);
  if (!result.ok) throw new Error('The scene was not written.');
  return new Uint8Array(result.data);
}

/** Reads the four characters at an offset. */
function idAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

/** Reads the 32-bit little-endian integer at an offset. */
function intAt(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer).getUint32(offset, true);
}

test('the file follows the layout of the specification', () => {
  const scene = createScene({ x: 3, y: 5, z: 4 });
  // Editor (2, 4, 1) is .vox (2, 4 - 1 - 1, 4): x kept, depth flipped, height last.
  scene.grid.setVoxel(2, 4, 1, 255, 1);
  scene.palette.setColor(1, { r: 1, g: 2, b: 3, a: 4 });
  scene.palette.setColor(255, { r: 5, g: 6, b: 7, a: 8 });

  const bytes = writtenBytes(scene);

  expect(idAt(bytes, 0)).toBe('VOX ');
  expect(intAt(bytes, 4)).toBe(150);
  expect(idAt(bytes, 8)).toBe('MAIN');
  expect(intAt(bytes, 12)).toBe(0);
  expect(intAt(bytes, 16)).toBe(bytes.length - 20);
  expect(idAt(bytes, 20)).toBe('SIZE');
  expect([intAt(bytes, 24), intAt(bytes, 28)]).toEqual([12, 0]);
  // Editor size (3, 5, 4) with Y up is .vox size (3, 4, 5) with Z up.
  expect([intAt(bytes, 32), intAt(bytes, 36), intAt(bytes, 40)]).toEqual([3, 4, 5]);
  expect(idAt(bytes, 44)).toBe('XYZI');
  expect([intAt(bytes, 48), intAt(bytes, 52)]).toEqual([8, 0]);
  expect(intAt(bytes, 56)).toBe(1);
  expect([...bytes.subarray(60, 64)]).toEqual([2, 2, 4, 255]);
  expect(idAt(bytes, 64)).toBe('RGBA');
  expect([intAt(bytes, 68), intAt(bytes, 72)]).toEqual([1024, 0]);
  // Color 1 is the first entry, color 255 the entry before last, the last one unused.
  expect([...bytes.subarray(76, 80)]).toEqual([1, 2, 3, 4]);
  expect([...bytes.subarray(76 + 254 * 4, 76 + 255 * 4)]).toEqual([5, 6, 7, 8]);
  expect([...bytes.subarray(76 + 255 * 4)]).toEqual([0, 0, 0, 0]);
  expect(bytes.length).toBe(76 + 1024);
});

test('a written scene reads back with the same positions, colors and palette', () => {
  const scene = createScene({ x: 40, y: 7, z: 256 }, 'Maison');
  scene.grid.setVoxel(0, 0, 0, 1, 1);
  scene.grid.setVoxel(39, 0, 0, 2, 1);
  scene.grid.setVoxel(0, 6, 0, 3, 2);
  scene.grid.setVoxel(0, 0, 255, 255, 3);
  scene.grid.setVoxel(33, 5, 100, 128, 3);
  scene.palette.setColor(3, { r: 12, g: 34, b: 56, a: 78 });
  scene.palette.setColor(255, { r: 255, g: 254, b: 253, a: 252 });
  setSceneSteps(scene, 3, 3);

  const written = writeVox(scene);
  if (!written.ok) throw new Error('The scene was not written.');
  const reread = readVox(written.data, 'Maison');

  if (!reread.ok) throw new Error(reread.error.detail);
  expect(written.voxelCount).toBe(5);
  expect(reread.scene.grid.size).toEqual(scene.grid.size);
  expect(voxelsAtStepOne(reread.scene)).toEqual(voxelsAtStepOne(scene));
  for (let index = 1; index <= 255; index += 1) {
    expect(reread.scene.palette.getColor(index)).toEqual(scene.palette.getColor(index));
  }
  // Build steps are not part of the format.
  expect(reread.scene.stepCount).toBe(1);
  expect(reread.warnings).toEqual([]);
});

test('an empty scene is not written', () => {
  expect(writeVox(createScene({ x: 8, y: 8, z: 8 }))).toEqual({
    ok: false,
    error: 'EMPTY_SCENE',
  });
});
