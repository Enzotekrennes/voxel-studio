/**
 * Material shared by every chunk mesh of the editing view: matte, colored per vertex,
 * with a step threshold that hides the voxels of later build steps without meshing again.
 * Exposes `createVoxelMaterial`, the `VoxelMaterial` it returns and the name of the
 * per-vertex step attribute the chunk geometries must provide.
 */
import { MeshStandardMaterial } from 'three';

import { MAX_STEP } from '../scene';

import { VOXEL_ROUGHNESS } from './render-config';

/** Name of the geometry attribute holding the build step of each vertex. */
export const STEP_ATTRIBUTE = 'voxelStep';

/** Threshold that shows every voxel: no voxel can carry a higher step. */
export const ALL_STEPS_VISIBLE = MAX_STEP;

/** The voxel material together with the threshold its shader reads. */
export interface VoxelMaterial {
  /** Material to assign to the chunk meshes. */
  readonly material: MeshStandardMaterial;
  /**
   * Shader uniform: vertices whose step is greater than `value` are not drawn. Changing
   * `value` takes effect on the next render.
   */
  readonly maxVisibleStep: { value: number };
}

/**
 * Creates the voxel material, with every step visible.
 *
 * The standard material is extended at compile time: the vertex shader moves the
 * vertices of hidden steps to a single point outside the view, so their triangles
 * collapse and cost no pixel. All vertices of a face share one step, hence a face is
 * hidden or shown as a whole.
 *
 * @returns The material and its threshold uniform. The caller disposes of the material.
 */
export function createVoxelMaterial(): VoxelMaterial {
  const maxVisibleStep = { value: ALL_STEPS_VISIBLE };
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: VOXEL_ROUGHNESS,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.maxVisibleStep = maxVisibleStep;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float ${STEP_ATTRIBUTE};
uniform float maxVisibleStep;`,
      )
      // fog_vertex is the last chunk of the vertex stage: nothing rewrites the position after it.
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
if ( ${STEP_ATTRIBUTE} > maxVisibleStep ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );`,
      );
  };
  return { material, maxVisibleStep };
}
