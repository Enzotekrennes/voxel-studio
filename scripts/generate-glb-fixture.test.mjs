/**
 * Writes `blender/tests/fixtures/three-steps.glb`, the reference file of the Blender
 * import tests: the export of the three-step reference scene described in
 * `src/features/formats/glb/test-support.ts`.
 *
 * Run it from the root of the project after any deliberate change of the `.glb` export:
 *
 *   pnpm vitest run --config scripts/glb-fixture.vitest.config.mjs
 *
 * It is not part of `pnpm test`; the unit tests only check that the file is up to date.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from 'vitest';

import { generateGlb } from '../src/features/formats/glb/glb-builder';
import { createThreeStepsScene } from '../src/features/formats/glb/test-support';

const FIXTURE_FILE = 'blender/tests/fixtures/three-steps.glb';

test('writes the three-step reference file', async () => {
  const result = await generateGlb(createThreeStepsScene());
  expect(result.ok).toBe(true);

  await mkdir(path.dirname(FIXTURE_FILE), { recursive: true });
  await writeFile(FIXTURE_FILE, new Uint8Array(result.data));
});
