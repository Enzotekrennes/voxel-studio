/**
 * Unit tests of the bevel shader extension. The shader is not compiled here (no WebGL in
 * unit tests): the tests check what is handed to the compiler, on the standard shader of
 * the installed Three.js, and the mathematics of the bevel profile it relies on.
 */
import { ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { expect, test } from 'vitest';

import { BEVEL_STRENGTH, BEVEL_WIDTH } from '../render-config';
import { createVoxelMaterial } from '../voxel-material';

import { addBevel } from './bevel';

/**
 * Runs the bevel extension on the standard shader, as the renderer does before compiling.
 *
 * @returns The shader handed to the compiler.
 */
function beveledShader(): WebGLProgramParametersWithUniforms {
  // Only the fields the extension touches matter; the renderer fills the others.
  const shader = {
    uniforms: {},
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  } as WebGLProgramParametersWithUniforms;
  addBevel(shader);
  return shader;
}

test('the vertex shader hands the position and the direction of the face to the pixels', () => {
  const shader = beveledShader();

  expect(shader.vertexShader).toMatch(
    /#include <common>\s+varying vec3 vVoxelPosition;\s+varying vec3 vVoxelNormal;/,
  );
  expect(shader.vertexShader).toMatch(
    /#include <begin_vertex>\s+vVoxelPosition = position;\s+vVoxelNormal = normal;/,
  );
});

test('the fragment shader tilts the lighting direction near the edges, with the configured width and strength', () => {
  const shader = beveledShader();

  const width = BEVEL_WIDTH.toFixed(4);
  expect(shader.fragmentShader).toContain(
    `vec3 t = clamp( fromEdge / ${width}, 0.0, 1.0 );`,
  );
  // The formula checked against the profile at the end of this file.
  expect(shader.fragmentShader).toContain(
    `return min( fromEdge, vec3( ${width} ) ) - ${width} * t * t * t * ( 1.0 - 0.5 * t );`,
  );
  expect(shader.fragmentShader).toContain(
    `vec3 beveled = normalize( faceNormal + tilt * ${BEVEL_STRENGTH.toFixed(4)} );`,
  );
  // Inserted where the lighting direction is final, and expressed in view space as it is.
  expect(shader.fragmentShader).toMatch(/#include <normal_fragment_maps>\s+\{/);
  expect(shader.fragmentShader).toContain(
    'normal = normalize( ( viewMatrix * vec4( beveled, 0.0 ) ).xyz );',
  );
});

test('the tilt is averaged over the pixel and never applied along the direction of the face', () => {
  const shader = beveledShader();

  expect(shader.fragmentShader).toContain(
    'vec3 pixel = max( fwidth( vVoxelPosition ), vec3( 1e-5 ) );',
  );
  expect(shader.fragmentShader).toContain(
    'vec3 tilt = ( before - after ) / pixel * ( 1.0 - abs( faceNormal ) );',
  );
});

test('every anchor of the standard shader was found: nothing is left out silently', () => {
  const shader = beveledShader();

  // Four insertions, each adding lines to the shader it rewrites.
  expect(shader.vertexShader.split('vVoxelPosition')).toHaveLength(3);
  expect(shader.fragmentShader.split('bevelProfileArea')).toHaveLength(4);
});

test('the voxel material of the preview carries the bevel on top of the step threshold', () => {
  const { material } = createVoxelMaterial({
    extendShader: addBevel,
    variant: 'maquette',
  });
  const shader = {
    uniforms: {},
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
  } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(
    shader,
    undefined as unknown as Parameters<typeof material.onBeforeCompile>[1],
  );

  expect(shader.vertexShader).toContain('if ( voxelStep > maxVisibleStep )');
  expect(shader.fragmentShader).toContain('bevelProfileArea');
  // A compiled shader of its own: the renderer must not reuse the one of the editing view.
  expect(material.customProgramCacheKey()).toBe('voxel-maquette');
  expect(createVoxelMaterial().material.customProgramCacheKey()).toBe('voxel-edit');
});

/**
 * The bevel profile of the shader, in TypeScript: how much the direction of a face is
 * tilted at a distance from an edge.
 *
 * @param fromEdge - Distance from the edge, in voxels.
 * @returns 1 at the edge, 0 from the bevel width on.
 */
function profile(fromEdge: number): number {
  const t = Math.min(Math.max(fromEdge / BEVEL_WIDTH, 0), 1);
  return 1 - t * t * (3 - 2 * t);
}

/**
 * The area under the profile, as the shader computes it.
 *
 * @param fromEdge - Distance from the edge, in voxels.
 * @returns The area between the edge and that distance.
 */
function profileArea(fromEdge: number): number {
  const t = Math.min(Math.max(fromEdge / BEVEL_WIDTH, 0), 1);
  return Math.min(fromEdge, BEVEL_WIDTH) - BEVEL_WIDTH * t * t * t * (1 - 0.5 * t);
}

test('the area formula of the shader is the integral of the bevel profile', () => {
  const steps = 20_000;
  for (const distance of [BEVEL_WIDTH / 4, BEVEL_WIDTH / 2, BEVEL_WIDTH, 0.5]) {
    let sum = 0;
    for (let index = 0; index < steps; index += 1) {
      sum += profile(((index + 0.5) * distance) / steps) * (distance / steps);
    }
    expect(profileArea(distance)).toBeCloseTo(sum, 7);
  }
  // Beyond the band, the area no longer grows: half the width of the band.
  expect(profileArea(0.5)).toBeCloseTo(BEVEL_WIDTH / 2, 12);
});
