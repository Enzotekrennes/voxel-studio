/**
 * Vitest configuration that runs only the script writing the reference `.glb` file of the
 * Blender tests. It reuses the browser simulation of the unit tests, which the glTF
 * exporter needs. Usage: see `generate-glb-fixture.test.mjs`.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['scripts/generate-glb-fixture.test.mjs'],
  },
});
