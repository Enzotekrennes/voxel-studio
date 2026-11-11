/**
 * Bevel of the voxels in the maquette preview, done in the shader: near each edge of a
 * voxel face, the surface direction used for lighting turns toward the neighboring face,
 * so light catches the edges as it does on a chamfered cube. The geometry is untouched:
 * the chunk meshes keep their flat faces and the silhouette stays sharp.
 * Exposes `addBevel`, a shader extension for `createVoxelMaterial`. It only reshades
 * faces; shadows and ambient occlusion are computed elsewhere, on the flat geometry.
 */
import type { WebGLProgramParametersWithUniforms } from 'three';

import { BEVEL_STRENGTH, BEVEL_WIDTH } from '../render-config';

/** Number of decimals of the settings written into the shader source. */
const GLSL_DECIMALS = 4;

/**
 * Adds the bevel to the shader of the voxel material.
 *
 * Each face of a voxel is one square of the chunk mesh, with its corners on whole
 * coordinates, so the fractional part of the position of a pixel is its place within the
 * face. Within `BEVEL_WIDTH` of an edge, the direction of the face is tilted outward,
 * toward the face on the other side of that edge, by up to `BEVEL_STRENGTH` (1 = halfway,
 * where two faces of a cube then agree), fading smoothly toward the inside of the face.
 * Every edge of every voxel is beveled, also between two voxels of a flat wall: each cube
 * reads as a separate piece.
 *
 * The band is a few pixels wide at best, and thinner than a pixel from afar: taken at the
 * center of each pixel, it would draw broken lines and flicker when the camera moves.
 * The tilt is therefore averaged over the extent of the pixel, exactly, from the area
 * under the bevel profile: two bands of opposite tilt that meet within one pixel (the
 * joint between two voxels seen from afar) cancel out instead of alternating.
 *
 * @param shader - Shader of a voxel material being prepared for compilation. Its meshes
 *   must not be moved, rotated or scaled: the position of a vertex is taken as its
 *   position in the scene.
 * @remarks Rewrites `shader.vertexShader` and `shader.fragmentShader`.
 */
export function addBevel(shader: WebGLProgramParametersWithUniforms): void {
  const width = BEVEL_WIDTH.toFixed(GLSL_DECIMALS);
  const strength = BEVEL_STRENGTH.toFixed(GLSL_DECIMALS);

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vVoxelPosition;
varying vec3 vVoxelNormal;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vVoxelPosition = position;
vVoxelNormal = normal;`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vVoxelPosition;
varying vec3 vVoxelNormal;

// Distance from a point to the nearest edge of its voxel face, along each axis.
vec3 bevelEdgeDistance( vec3 point ) {
	vec3 inFace = fract( point );
	return min( inFace, 1.0 - inFace );
}

// Area under the bevel profile ( 1 - smoothstep ) between an edge and a distance from it.
vec3 bevelProfileArea( vec3 fromEdge ) {
	vec3 t = clamp( fromEdge / ${width}, 0.0, 1.0 );
	return min( fromEdge, vec3( ${width} ) ) - ${width} * t * t * t * ( 1.0 - 0.5 * t );
}`,
    )
    // After normal_fragment_maps, `normal` is the view-space direction the lighting uses.
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
{
	vec3 faceNormal = normalize( vVoxelNormal );
	// Extent of the pixel along each axis of the scene; never 0, it divides below.
	vec3 pixel = max( fwidth( vVoxelPosition ), vec3( 1e-5 ) );
	vec3 before = bevelProfileArea( bevelEdgeDistance( vVoxelPosition - 0.5 * pixel ) );
	vec3 after = bevelProfileArea( bevelEdgeDistance( vVoxelPosition + 0.5 * pixel ) );
	// No tilt along the axis the face looks along: there, the fractional part is noise.
	vec3 tilt = ( before - after ) / pixel * ( 1.0 - abs( faceNormal ) );
	vec3 beveled = normalize( faceNormal + tilt * ${strength} );
	normal = normalize( ( viewMatrix * vec4( beveled, 0.0 ) ).xyz );
}`,
    );
}
