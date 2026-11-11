/**
 * Helpers shared by the unit tests that need a scene too heavy to be opened: the
 * checkerboard, where no voxel touches another by a face, so each one shows its six
 * faces. Not part of the public API.
 */
import { createScene, type Scene } from '../scene';

/**
 * Edge of the smallest cubic checkerboard used as "too heavy" in the tests: 442 368
 * voxels showing 2 654 208 faces, above the limit of 2 400 000, in a scene still quick
 * to build, to write to a file and to read back.
 */
export const HEAVY_CHECKERBOARD_SIZE = 96;

/**
 * Creates a cubic scene filled as a 3D checkerboard: one cell out of two, none sharing a
 * face with another, all of color 1 at step 1.
 *
 * @param size - Edge of the scene in voxels, 1 to 256.
 * @param name - Name of the scene; the default scene name when omitted.
 * @returns The scene; it holds half of the cells, rounded up, and shows six faces per
 *   voxel.
 */
export function createCheckerboardScene(size: number, name?: string): Scene {
  const scene = createScene({ x: size, y: size, z: size }, name);
  for (let z = 0; z < size; z += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = (y + z) % 2; x < size; x += 2) scene.grid.setVoxel(x, y, z, 1, 1);
    }
  }
  return scene;
}
