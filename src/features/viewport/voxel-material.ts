/**
 * Materials of the chunk meshes: matte, colored per vertex, with a step threshold that
 * hides the voxels of later build steps, and removes the ambient occlusion they cast,
 * without meshing again.
 * Exposes `createVoxelMaterial` (the material of the editing view, and the base of the
 * maquette preview's), `createVoxelDepthMaterial` (what the voxels are drawn with into a
 * shadow map), `hideLaterSteps` (the threshold itself, for any shader that draws chunk
 * geometry), the `VoxelMaterial` returned and the names of the per-vertex attributes the
 * chunk geometries must provide.
 *
 * Every material that draws chunk geometry must go through `hideLaterSteps` with the
 * same threshold: a pass that draws the chunks with another material (a depth-only or
 * normal-only substitute) would show the voxels the replay hides.
 */
import {
  MeshDepthMaterial,
  MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from 'three';

import { MAX_STEP } from '../scene';

import { AMBIENT_OCCLUSION_DARKEST_BRIGHTNESS, VOXEL_ROUGHNESS } from './render-config';

/** Name of the geometry attribute holding the build step of each vertex. */
export const STEP_ATTRIBUTE = 'voxelStep';

/**
 * Name of the geometry attribute holding, for each vertex, the build steps of the three
 * cells that can shade it; see `ChunkMeshData.occluderSteps`.
 */
export const OCCLUDER_STEPS_ATTRIBUTE = 'occluderSteps';

/** Threshold that shows every voxel: no voxel can carry a higher step. */
export const ALL_STEPS_VISIBLE = MAX_STEP;

/**
 * Step threshold shared by the shaders that draw voxels: vertices whose step is greater
 * than `value` are not drawn. Changing `value` takes effect on the next render.
 */
export interface StepThreshold {
  value: number;
}

/** The voxel material together with the threshold its shader reads. */
export interface VoxelMaterial {
  /** Material to assign to the chunk meshes. */
  readonly material: MeshStandardMaterial;
  /**
   * Shader uniform: vertices whose step is greater than `value` are not drawn, and voxels
   * of a step greater than `value` cast no ambient occlusion. Changing `value` takes
   * effect on the next render.
   */
  readonly maxVisibleStep: StepThreshold;
}

/** Options of {@link createVoxelMaterial}. */
export interface VoxelMaterialOptions {
  /**
   * Threshold to read instead of a new one, to make several materials hide the same
   * steps. A new threshold showing every step when omitted.
   */
  readonly maxVisibleStep?: StepThreshold;
  /**
   * Further changes to the shader, applied after the step threshold and the ambient
   * occlusion were added. Requires `variant`.
   */
  readonly extendShader?: (shader: WebGLProgramParametersWithUniforms) => void;
  /**
   * Name of the shader variant, different for each `extendShader`. The renderer shares
   * a compiled shader between materials it takes for identical; the name tells it this
   * material is not the plain one.
   */
  readonly variant?: string;
}

/**
 * Makes a shader hide the voxels of the build steps after a threshold: its vertex stage
 * moves the vertices of hidden steps to a single point outside the view, so their
 * triangles collapse and cost no pixel. All vertices of a face share one step, hence a
 * face is hidden or shown as a whole. The geometry must carry the `STEP_ATTRIBUTE`.
 *
 * @param shader - Shader being prepared for compilation, from `onBeforeCompile` of a
 *   Three.js built-in material.
 * @param maxVisibleStep - Threshold the shader reads at each render.
 * @param lastVertexChunk - Name of the last chunk of the vertex stage of that shader,
 *   without `#include`: the vertices are moved right after it, where nothing rewrites
 *   the position anymore.
 * @remarks Rewrites `shader.vertexShader` and adds the `maxVisibleStep` uniform.
 */
export function hideLaterSteps(
  shader: WebGLProgramParametersWithUniforms,
  maxVisibleStep: StepThreshold,
  lastVertexChunk: string,
): void {
  const lastInclude = `#include <${lastVertexChunk}>`;
  shader.uniforms.maxVisibleStep = maxVisibleStep;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
attribute float ${STEP_ATTRIBUTE};
uniform float maxVisibleStep;`,
    )
    .replace(
      lastInclude,
      `${lastInclude}
if ( ${STEP_ATTRIBUTE} > maxVisibleStep ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );`,
    );
}

/**
 * Creates the voxel material, with every step visible unless a threshold is given.
 *
 * The standard material is extended at compile time. Its vertex shader hides the
 * vertices of the steps after the threshold (see {@link hideLaterSteps}).
 *
 * Ambient occlusion is computed in the same shader: a vertex is darkened by the cells
 * around it whose step is within the threshold, with the levels of the chunk mesher
 * (two filled sides give the darkest level). A hidden voxel therefore leaves no shade on
 * its visible neighbors during a replay.
 *
 * @param options - See {@link VoxelMaterialOptions}; the material of the editing view
 *   when omitted.
 * @returns The material and its threshold uniform. The caller disposes of the material.
 */
export function createVoxelMaterial(options: VoxelMaterialOptions = {}): VoxelMaterial {
  const { extendShader, variant = 'edit' } = options;
  const maxVisibleStep = options.maxVisibleStep ?? { value: ALL_STEPS_VISIBLE };
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: VOXEL_ROUGHNESS,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    // fog_vertex is the last chunk of the vertex stage: nothing rewrites the position after it.
    hideLaterSteps(shader, maxVisibleStep, 'fog_vertex');
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 ${OCCLUDER_STEPS_ATTRIBUTE};`,
      )
      // After color_vertex, vColor holds the vertex color the fragment stage reads.
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
vec3 occluders = step( ${OCCLUDER_STEPS_ATTRIBUTE}, vec3( maxVisibleStep ) );
float openness = occluders.x + occluders.y > 1.5 ? 0.0 : 3.0 - occluders.x - occluders.y - occluders.z;
vColor.rgb *= mix( ${AMBIENT_OCCLUSION_DARKEST_BRIGHTNESS.toFixed(3)}, 1.0, openness / 3.0 );`,
      );
    extendShader?.(shader);
  };
  // Without it, the renderer keys the compiled shader on the text of `onBeforeCompile`,
  // which is the same for every variant.
  material.customProgramCacheKey = () => `voxel-${variant}`;
  return { material, maxVisibleStep };
}

/**
 * Creates the material the chunk meshes are drawn with into a shadow map: depth only,
 * with the same step threshold as the voxel material, so that a voxel hidden by the
 * replay casts no shadow. Assign it to `customDepthMaterial` of every chunk mesh; the
 * default depth material of the renderer knows nothing of build steps.
 *
 * @param maxVisibleStep - Threshold of the voxel material the shadow must follow.
 * @returns The material. The caller disposes of it.
 */
export function createVoxelDepthMaterial(
  maxVisibleStep: StepThreshold,
): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    // clipping_planes_vertex is the last chunk of the depth vertex stage.
    hideLaterSteps(shader, maxVisibleStep, 'clipping_planes_vertex');
  };
  material.customProgramCacheKey = () => 'voxel-depth';
  return material;
}
