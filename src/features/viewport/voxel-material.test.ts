/**
 * Unit tests of the voxel materials: default step threshold, the shader extension that
 * hides later steps and the occlusion they cast, the threshold shared by several
 * materials, and the depth material that keeps hidden voxels out of the shadow map. The
 * shaders are not compiled here (no WebGL in unit tests); the tests check what is handed
 * to the compiler, on the shaders of the installed Three.js.
 */
import { ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { expect, test } from 'vitest';

import { MAX_STEP } from '../scene';

import {
  ALL_STEPS_VISIBLE,
  OCCLUDER_STEPS_ATTRIBUTE,
  STEP_ATTRIBUTE,
  createVoxelDepthMaterial,
  createVoxelMaterial,
  hideLaterSteps,
} from './voxel-material';

test('every step is visible by default and colors come from the vertices', () => {
  const { material, maxVisibleStep } = createVoxelMaterial();

  expect(ALL_STEPS_VISIBLE).toBe(MAX_STEP);
  expect(maxVisibleStep.value).toBe(MAX_STEP);
  expect(material.vertexColors).toBe(true);
});

/** A material whose shader the renderer lets the application rewrite before compiling. */
interface ExtensibleMaterial {
  onBeforeCompile(
    shader: WebGLProgramParametersWithUniforms,
    renderer: Parameters<
      ReturnType<typeof createVoxelMaterial>['material']['onBeforeCompile']
    >[1],
  ): void;
}

/**
 * Runs the shader extension of a material on a shader of Three.js, as the renderer does
 * before compiling.
 *
 * @param material - Material under test.
 * @param vertexShader - Vertex shader the material is based on; the standard one by
 *   default.
 * @returns The shader handed to the compiler.
 */
function extendedShader(
  material: ExtensibleMaterial,
  vertexShader: string = ShaderLib.standard.vertexShader,
): WebGLProgramParametersWithUniforms {
  // Only the fields the extension touches matter; the renderer fills the others.
  const shader = {
    uniforms: {},
    vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(
    shader,
    undefined as unknown as Parameters<ExtensibleMaterial['onBeforeCompile']>[1],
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

test('a second material can read the threshold of the first: both hide the same steps', () => {
  const edit = createVoxelMaterial();
  const preview = createVoxelMaterial({
    maxVisibleStep: edit.maxVisibleStep,
    variant: 'preview',
  });

  expect(preview.maxVisibleStep).toBe(edit.maxVisibleStep);
  expect(extendedShader(preview.material).uniforms.maxVisibleStep).toBe(
    edit.maxVisibleStep,
  );
  edit.maxVisibleStep.value = 2;
  expect(preview.maxVisibleStep.value).toBe(2);
});

test('a further shader change runs after the threshold, in a shader variant of its own', () => {
  const calls: string[] = [];
  const { material } = createVoxelMaterial({
    variant: 'preview',
    extendShader: (shader) => {
      calls.push(
        shader.vertexShader.includes('maxVisibleStep') ? 'after threshold' : 'before',
      );
    },
  });

  extendedShader(material);

  expect(calls).toEqual(['after threshold']);
  // The renderer shares compiled shaders by this key: each variant needs its own.
  expect(material.customProgramCacheKey()).toBe('voxel-preview');
  expect(createVoxelMaterial().material.customProgramCacheKey()).toBe('voxel-edit');
});

test('the depth material of the shadow map hides the same steps as the voxel material', () => {
  const { maxVisibleStep } = createVoxelMaterial();
  const depth = createVoxelDepthMaterial(maxVisibleStep);
  const shader = extendedShader(depth, ShaderLib.depth.vertexShader);

  expect(shader.uniforms.maxVisibleStep).toBe(maxVisibleStep);
  expect(shader.vertexShader).toContain(`attribute float ${STEP_ATTRIBUTE};`);
  // Moved after the last chunk that writes the position: nothing brings the vertex back.
  expect(shader.vertexShader).toMatch(
    /#include <clipping_planes_vertex>\s+if \( voxelStep > maxVisibleStep \) gl_Position = vec4\( 2\.0, 2\.0, 2\.0, 1\.0 \);/,
  );
  expect(shader.vertexShader.lastIndexOf('#include <')).toBeLessThan(
    shader.vertexShader.indexOf('if ( voxelStep > maxVisibleStep )'),
  );
  expect(depth.customProgramCacheKey()).toBe('voxel-depth');
});

test('in the voxel shader too, no chunk writes the position after the threshold', () => {
  const shader = extendedShader(createVoxelMaterial().material);

  expect(shader.vertexShader.lastIndexOf('#include <')).toBeLessThan(
    shader.vertexShader.indexOf('if ( voxelStep > maxVisibleStep )'),
  );
});

test('hideLaterSteps moves the hidden vertices right after the chunk it is given', () => {
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
  } as WebGLProgramParametersWithUniforms;
  const threshold = { value: 3 };

  hideLaterSteps(shader, threshold, 'project_vertex');

  expect(shader.uniforms.maxVisibleStep).toBe(threshold);
  expect(shader.vertexShader).toBe(
    `#include <common>
attribute float voxelStep;
uniform float maxVisibleStep;
void main() {
#include <project_vertex>
if ( voxelStep > maxVisibleStep ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
  );
});
