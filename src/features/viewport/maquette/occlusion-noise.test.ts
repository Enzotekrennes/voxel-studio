/**
 * Unit tests of the noise of the ambient occlusion blur: the same texture at each call,
 * tiled, with values spread over the whole range.
 */
import { RepeatWrapping } from 'three';
import { expect, test } from 'vitest';

import { createOcclusionNoiseTexture } from './occlusion-noise';

/**
 * Reads the bytes of a noise texture.
 *
 * @param texture - Texture under test.
 * @returns Its values, 4 per texel.
 */
function bytesOf(texture: ReturnType<typeof createOcclusionNoiseTexture>): Uint8Array {
  const { data } = texture.image;
  if (!(data instanceof Uint8Array)) throw new Error('The noise is not made of bytes.');
  return data;
}

test('two textures hold the same values: the preview is reproducible', () => {
  const first = bytesOf(createOcclusionNoiseTexture());
  const second = bytesOf(createOcclusionNoiseTexture());

  expect(Array.from(second)).toEqual(Array.from(first));
});

test('the texture is a 64 × 64 tile of four values per texel', () => {
  const texture = createOcclusionNoiseTexture();

  expect(texture.image.width).toBe(64);
  expect(texture.image.height).toBe(64);
  expect(bytesOf(texture)).toHaveLength(64 * 64 * 4);
  expect(texture.wrapS).toBe(RepeatWrapping);
  expect(texture.wrapT).toBe(RepeatWrapping);
});

test('the values are spread evenly over the range of a byte', () => {
  const data = bytesOf(createOcclusionNoiseTexture());
  const quarters = [0, 0, 0, 0];
  let sum = 0;
  for (const value of data) {
    quarters[Math.floor(value / 64)] = (quarters[Math.floor(value / 64)] ?? 0) + 1;
    sum += value;
  }

  expect(sum / data.length).toBeGreaterThan(120);
  expect(sum / data.length).toBeLessThan(135);
  // Each quarter of the range holds about a quarter of the 16 384 values.
  for (const count of quarters) {
    expect(count).toBeGreaterThan(data.length * 0.23);
    expect(count).toBeLessThan(data.length * 0.27);
  }
});
