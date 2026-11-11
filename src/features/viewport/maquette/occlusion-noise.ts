/**
 * Noise read by the blur of the screen-space ambient occlusion, identical at each launch.
 * The Three.js pass draws its own at random when it is created, which made two renders of
 * the same scene differ from one viewport to the next; with a fixed noise, the preview
 * and the capture of a scene are reproducible.
 * Exposes `createOcclusionNoiseTexture`.
 */
import { DataTexture, RGBAFormat, RepeatWrapping, UnsignedByteType } from 'three';

/** Side of the noise texture, in texels: the size the Three.js pass uses. */
const NOISE_SIZE = 64;

/** Number of values per texel (red, green, blue, alpha). */
const CHANNELS = 4;

/** Number of values a byte can take. */
const BYTE_RANGE = 256;

/** Start of the pseudo-random sequence; any value does, it only has to stay the same. */
const NOISE_SEED = 0x5eed1e55;

/**
 * Creates a generator of pseudo-random numbers that always gives the same sequence for
 * a seed (the "mulberry32" generator: 32 bits of state, enough for a noise texture).
 *
 * @param seed - Start of the sequence, an unsigned 32-bit integer.
 * @returns A function returning the next number of the sequence, from 0 included to 1
 *   excluded, evenly spread.
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Creates the noise texture of the ambient occlusion blur: evenly spread values, tiled
 * over the image. The blur turns its sampling pattern by the value it reads at each
 * pixel, which hides the pattern.
 *
 * @returns The texture, the same values at each call. The caller disposes of it.
 */
export function createOcclusionNoiseTexture(): DataTexture {
  const random = createRandom(NOISE_SEED);
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * CHANNELS);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.floor(random() * BYTE_RANGE);
  }
  const texture = new DataTexture(
    data,
    NOISE_SIZE,
    NOISE_SIZE,
    RGBAFormat,
    UnsignedByteType,
  );
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
