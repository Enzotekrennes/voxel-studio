/**
 * Unit tests of the voxel material: default step threshold and the shader extension
 * that hides later steps and the occlusion they cast. The shader is not compiled here (no WebGL in unit tests); the
 * tests check what is handed to the compiler.
 */
import { ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { expect, test } from 'vitest';

import { MAX_STEP } from '../scene';

import {
  ALL_STEPS_VISIBLE,
  OCCLUDER_STEPS_ATTRIBUTE,
  STEP_ATTRIBUTE,
  createVoxelMaterial,
} from './voxel-material';

test('every step is visible by default and colors come from the vertices', () => {
  const { material, maxVisibleStep } = createVoxelMaterial();

  expect(ALL_STEPS_VISIBLE).toBe(MAX_STEP);
  expect(maxVisibleStep.value).toBe(MAX_STEP);
  expect(material.vertexColors).toBe(true);
});

/**
 * Runs the shader extension of a material on the standard shader, as the renderer does
 * before compiling.
 *
 * @param material - Voxel material under test.
 * @returns The shader handed to the compiler.
 */
function extendedShader(
  material: ReturnType<typeof createVoxelMaterial>['material'],
): WebGLProgramParametersWithUniforms {
  // Only the fields the extension touches matter; the renderer fills the others.
  const shader = {
    uniforms: {},
    vertexShader: ShaderLib.standard.vertexShader,
  } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(
    shader,
    undefined as unknown as Parameters<typeof material.onBeforeCompile>[1],
  );
  return shader;
}

test('the vertex shader hides the vertices above the threshold shared with the caller', () => {
  const { material, maxVisibleStep } = createVoxelMaterial();
  const shader = extendedShader(material);

  expect(shader.uniforms.maxVisibleStep).toBe(maxVisibleStep);
  expect(shader.vertexShader).toContain(`attribute float ${STEP_ATTRIBUTE};`);
  expect(shader.vertexShader).toContain('uniform float maxVisibleStep;');
  expect(shader.vertexShader).toMatch(
    /#include <fog_vertex>\s+if \( voxelStep > maxVisibleStep \) gl_Position = vec4\( 2\.0, 2\.0, 2\.0, 1\.0 \);/,
  );
});

test('the vertex shader shades each vertex with the occluders within the threshold', () => {
  const shader = extendedShader(createVoxelMaterial().material);

  expect(shader.vertexShader).toContain(`attribute vec3 ${OCCLUDER_STEPS_ATTRIBUTE};`);
  expect(shader.vertexShader).toMatch(
    /#include <color_vertex>\s+vec3 occluders = step\( occluderSteps, vec3\( maxVisibleStep \) \);/,
  );
  expect(shader.vertexShader).toContain(
    'vColor.rgb *= mix( 0.700, 1.0, openness / 3.0 );',
  );
});
