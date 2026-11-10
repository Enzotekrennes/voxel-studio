/**
 * Unit tests of the `.glb` generation: the file is generated, then read back from its
 * binary header and its JSON to check the step nodes, their extras, the vertex colors,
 * the scene extras, the unit and the origin. Also checks that the reference file of the
 * Blender tests is up to date.
 */
import { readFile } from 'node:fs/promises';

import { describe, expect, test } from 'vitest';

import { createScene, setSceneSteps, type Scene } from '../../scene';

import {
  GLB_FORMAT_VERSION,
  GLB_GENERATOR,
  GLB_MATERIAL_NAME,
  VOXEL_SIZE_METERS,
  buildStepsScene,
  generateGlb,
  stepNodeName,
} from './glb-builder';
import {
  THREE_STEPS_COLORS,
  createThreeStepsScene,
  parseGlb,
  readAccessor,
  type ParsedGlb,
} from './test-support';

const REFERENCE_FILE = 'blender/tests/fixtures/three-steps.glb';

/**
 * Generates the file of a scene that is known to hold voxels and parses it.
 *
 * @param scene - Scene to export.
 * @returns The parsed file.
 * @throws Error when the generation reports an empty scene.
 */
async function generateAndParse(scene: Scene): Promise<ParsedGlb> {
  const result = await generateGlb(scene);
  if (!result.ok) throw new Error(`Generation refused: ${result.error}.`);
  return parseGlb(result.data);
}

/**
 * Converts an 8-bit sRGB channel to its linear value, as glTF vertex colors expect.
 *
 * @param channel - Channel value, 0 to 255.
 * @returns The linear value, 0 to 1.
 */
function linear(channel: number): number {
  const encoded = channel / 255;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

describe('step node names', () => {
  test('the step is padded to 4 digits and never truncated', () => {
    expect(stepNodeName(1)).toBe('step_0001');
    expect(stepNodeName(42)).toBe('step_0042');
    expect(stepNodeName(65535)).toBe('step_65535');
  });
});

describe('generated file', () => {
  test('a three-step scene gives nodes step_0001 to step_0003 with extras.step', async () => {
    const { json } = await generateAndParse(createThreeStepsScene());

    expect(json.asset.version).toBe('2.0');
    expect(json.scenes).toHaveLength(1);
    const nodes = (json.scenes[0]?.nodes ?? []).map((index) => json.nodes?.[index]);
    expect(nodes.map((node) => node?.name)).toEqual([
      'step_0001',
      'step_0002',
      'step_0003',
    ]);
    expect(nodes.map((node) => node?.extras)).toEqual([
      { step: 1 },
      { step: 2 },
      { step: 3 },
    ]);
    expect(nodes.map((node) => node?.mesh)).toEqual([0, 1, 2]);
  });

  test('the scene extras describe the file', async () => {
    const { json } = await generateAndParse(createThreeStepsScene());

    expect(json.scenes[0]?.extras).toEqual({
      voxelSize: VOXEL_SIZE_METERS,
      stepCount: 3,
      formatVersion: GLB_FORMAT_VERSION,
      generator: GLB_GENERATOR,
    });
    expect(GLB_GENERATOR).toBe('Voxel Studio');
  });

  test('every mesh has COLOR_0 equal to the linear palette color of its step', async () => {
    const glb = await generateAndParse(createThreeStepsScene());

    expect(glb.json.meshes).toHaveLength(3);
    glb.json.meshes?.forEach((mesh, position) => {
      expect(mesh.primitives).toHaveLength(1);
      const attributes = mesh.primitives[0]?.attributes ?? {};
      expect(Object.keys(attributes).sort()).toEqual(['COLOR_0', 'NORMAL', 'POSITION']);

      const colors = readAccessor(glb, attributes.COLOR_0 ?? -1);
      const positions = readAccessor(glb, attributes.POSITION ?? -1);
      expect(colors).toHaveLength(positions.length);
      const expected = THREE_STEPS_COLORS[position] ?? { r: 0, g: 0, b: 0 };
      for (let vertex = 0; vertex < colors.length / 3; vertex += 1) {
        expect(colors[vertex * 3]).toBeCloseTo(linear(expected.r), 6);
        expect(colors[vertex * 3 + 1]).toBeCloseTo(linear(expected.g), 6);
        expect(colors[vertex * 3 + 2]).toBeCloseTo(linear(expected.b), 6);
      }
    });
  });

  test('all meshes share one vertex-color material', async () => {
    const { json } = await generateAndParse(createThreeStepsScene());

    expect(json.materials?.map((material) => material.name)).toEqual([GLB_MATERIAL_NAME]);
    expect(json.meshes?.map((mesh) => mesh.primitives[0]?.material)).toEqual([0, 0, 0]);
  });

  test('faces are merged: 12, 10 and 10 triangles for the three steps', async () => {
    const glb = await generateAndParse(createThreeStepsScene());

    const triangleCounts = glb.json.meshes?.map(
      (mesh) => readAccessor(glb, mesh.primitives[0]?.indices ?? -1).length / 3,
    );
    // The slab keeps its whole top face under the later steps; steps 2 and 3 lose the
    // face that rests on an earlier step.
    expect(triangleCounts).toEqual([12, 10, 10]);
  });

  test('a full 10x10x1 wall is exported as 12 triangles', async () => {
    const scene = createScene({ x: 16, y: 16, z: 16 });
    for (let y = 0; y < 10; y += 1) {
      for (let x = 0; x < 10; x += 1) {
        scene.grid.setVoxel(x, y, 0, 5, 1);
      }
    }

    const glb = await generateAndParse(scene);

    expect(glb.json.meshes).toHaveLength(1);
    const indices = glb.json.meshes?.[0]?.primitives[0]?.indices ?? -1;
    expect(readAccessor(glb, indices).length / 3).toBe(12);
  });

  test('nodes sit at the center of their step, in meters from the footprint center', async () => {
    const glb = await generateAndParse(createThreeStepsScene());

    const translations = glb.json.nodes?.map((node) => node.translation);
    const expected = [
      [0, 0.005, 0],
      [-0.01, 0.02, -0.01],
      [-0.015, 0.035, -0.015],
    ];
    expected.forEach((translation, position) => {
      translation.forEach((value, axis) => {
        expect(translations?.[position]?.[axis]).toBeCloseTo(value, 6);
      });
    });
    for (const node of glb.json.nodes ?? []) {
      expect(node.matrix).toBeUndefined();
      expect(node.rotation ?? [0, 0, 0, 1]).toEqual([0, 0, 0, 1]);
      expect(node.scale ?? [1, 1, 1]).toEqual([1, 1, 1]);
    }
  });

  test('vertices are in meters, relative to the center of their step', async () => {
    const glb = await generateAndParse(createThreeStepsScene());

    const slab = glb.json.meshes?.[0]?.primitives[0]?.attributes.POSITION ?? -1;
    const positions = readAccessor(glb, slab);
    const axisValues = (axis: number): number[] =>
      positions.filter((_, index) => index % 3 === axis);
    // The slab is 6x1x6 voxels of 1 cm, centered on its node.
    expect(Math.min(...axisValues(0))).toBeCloseTo(-0.03, 6);
    expect(Math.max(...axisValues(0))).toBeCloseTo(0.03, 6);
    expect(Math.min(...axisValues(1))).toBeCloseTo(-0.005, 6);
    expect(Math.max(...axisValues(1))).toBeCloseTo(0.005, 6);
    expect(Math.min(...axisValues(2))).toBeCloseTo(-0.03, 6);
    expect(Math.max(...axisValues(2))).toBeCloseTo(0.03, 6);
  });

  test('a step without voxels leaves a gap in the node names', async () => {
    const scene = createScene({ x: 8, y: 8, z: 8 });
    scene.grid.setVoxel(0, 0, 0, 5, 1);
    scene.grid.setVoxel(4, 0, 0, 5, 3);
    setSceneSteps(scene, 4, 4);

    const result = await generateGlb(scene);
    if (!result.ok) throw new Error('Generation refused.');
    const { json } = parseGlb(result.data);

    expect(result.exportedStepCount).toBe(2);
    expect(json.nodes?.map((node) => node.name)).toEqual(['step_0001', 'step_0003']);
    expect(json.nodes?.map((node) => node.extras)).toEqual([{ step: 1 }, { step: 3 }]);
    expect(json.scenes[0]?.extras?.stepCount).toBe(4);
  });
});

describe('empty scene', () => {
  test('nothing is generated', async () => {
    const result = await generateGlb(createScene({ x: 8, y: 8, z: 8 }));

    expect(result).toEqual({ ok: false, error: 'EMPTY_SCENE' });
  });

  test('the exported scene has no mesh', () => {
    expect(buildStepsScene(createScene({ x: 8, y: 8, z: 8 })).children).toHaveLength(0);
  });
});

describe('reference file of the Blender tests', () => {
  test('it is the current export of the three-step reference scene', async () => {
    const result = await generateGlb(createThreeStepsScene());
    if (!result.ok) throw new Error('Generation refused.');

    // When this fails after a deliberate change of the export, regenerate the file with
    // the command documented in scripts/generate-glb-fixture.test.mjs.
    const reference = await readFile(REFERENCE_FILE);
    expect(Buffer.from(result.data).equals(reference)).toBe(true);
  });
});
