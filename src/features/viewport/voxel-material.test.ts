/**
 * Unit tests of the voxel material: default step threshold and the shader extension
 * that hides later steps. The shader is not compiled here (no WebGL in unit tests); the
 * tests check what is handed to the compiler.
 */
import { ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { expect, test } from 'vitest';

import { MAX_STEP } from '../scene';

import { ALL_STEPS_VISIBLE, STEP_ATTRIBUTE, createVoxelMaterial } from './voxel-material';

test('every step is visible by default and colors come from the vertices', () => {
  const { material, maxVisibleStep } = createVoxelMaterial();

  expect(ALL_STEPS_VISIBLE).toBe(MAX_STEP);
  expect(maxVisibleStep.value).toBe(MAX_STEP);
  expect(material.vertexColors).toBe(true);
});

test('the vertex shader hides the vertices above the threshold shared with the caller', () => {
  const { material, maxVisibleStep } = createVoxelMaterial();
  // Only the fields the extension touches matter; the renderer fills the others.
  const shader = {
    uniforms: {},
    vertexShader: ShaderLib.standard.vertexShader,
  } as WebGLProgramParametersWithUniforms;

  material.onBeforeCompile(
    shader,
    undefined as unknown as Parameters<typeof material.onBeforeCompile>[1],
  );

  expect(shader.uniforms.maxVisibleStep).toBe(maxVisibleStep);
  expect(shader.vertexShader).toContain(`attribute float ${STEP_ATTRIBUTE};`);
  expect(shader.vertexShader).toContain('uniform float maxVisibleStep;');
  expect(shader.vertexShader).toMatch(
    /#include <fog_vertex>\s+if \( voxelStep > maxVisibleStep \) gl_Position = vec4\( 2\.0, 2\.0, 2\.0, 1\.0 \);/,
  );
});
