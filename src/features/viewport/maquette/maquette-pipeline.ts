/**
 * Image of the maquette preview: draws the model of a scene (voxels and table, lit, with
 * the shadows the renderer casts) into a high-precision multisampled image, computes the
 * screen-space ambient occlusion from the depth of that image, then composes the result
 * into the canvas over the backdrop, tone mapped as the editing view is. The depth of the
 * model is handed over to the canvas too, so that overlays drawn afterwards are hidden by
 * the voxels in front of them.
 * Exposes `createMaquettePipeline` and the `MaquettePipeline` it returns. What the model
 * is made of, its materials and the shadow of the light are prepared by the engine
 * (`viewport-engine.ts`): the pipeline draws the scene as it is given.
 *
 * The chunk meshes are drawn once, with their own material. The ambient occlusion reads
 * the depth that draw produced, and the surface directions it needs are worked out of
 * that same depth, so no pass draws the voxels with a substitute material: what the step
 * threshold of the voxel material hides cannot come back as an occluder.
 */
import {
  AlwaysDepth,
  Color,
  DepthTexture,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  NoBlending,
  ShaderMaterial,
  UnsignedIntType,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Scene as RenderScene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

import {
  MAQUETTE_SAMPLES,
  OVERLAY_DEPTH_TOLERANCE,
  SCREEN_OCCLUSION_CONTRAST,
  SCREEN_OCCLUSION_DENOISE_RADIUS,
  SCREEN_OCCLUSION_DENOISE_SAMPLES,
  SCREEN_OCCLUSION_INTENSITY,
  SCREEN_OCCLUSION_RADIUS,
  SCREEN_OCCLUSION_SAMPLES,
  SCREEN_OCCLUSION_THICKNESS,
} from '../render-config';

import { createOcclusionNoiseTexture } from './occlusion-noise';

/** What a maquette pipeline draws, and where. */
export interface MaquettePipelineOptions {
  /** Renderer of the viewport; the final image goes to its canvas. */
  readonly renderer: WebGLRenderer;
  /**
   * Scene to draw. While the pipeline renders, it must have no background (the backdrop
   * is composed behind the model instead) and its voxel meshes must not be drawn with a
   * material that ignores the step threshold.
   */
  readonly scene: RenderScene;
  /** Camera of the viewport; the layers it shows are the model the pipeline draws. */
  readonly camera: PerspectiveCamera;
  /** Backdrop laid behind the model, as it is: no light, no tone mapping. */
  readonly backdrop: Texture;
  /** Width of the image, in pixels: the drawing buffer of the canvas. */
  readonly width: number;
  /** Height of the image, in pixels. */
  readonly height: number;
}

/** The passes of the maquette preview. */
export interface MaquettePipeline {
  /**
   * Adapts the passes to a new size of the drawing buffer of the canvas.
   *
   * @param width - Width of the image, in pixels, at least 1.
   * @param height - Height of the image, in pixels, at least 1.
   */
  setSize(width: number, height: number): void;
  /**
   * Draws the model into the canvas: lit colors with ambient occlusion over the backdrop,
   * tone mapped with the settings of the renderer, and the depth of the model.
   *
   * @remarks Leaves the canvas as the render target. The shadow map is redrawn by the
   *   renderer when it was asked to.
   */
  render(): void;
  /**
   * Checks that the preview can produce an image on this graphics card: runs a first
   * draw, then verifies that every shader compiled and that every intermediate image
   * can be drawn into. Neither failure throws by itself in WebGL.
   *
   * @param draw - Draws one complete frame of the preview, `render` included.
   * @throws Error when a shader failed to compile or an intermediate image is unusable,
   *   with what the graphics driver reported.
   */
  checkFirstImage(draw: () => void): void;
  /** Releases the GPU resources of the passes. The pipeline must not be used afterwards. */
  dispose(): void;
}

/** Vertex stage of the full-screen passes: hands the place in the image to the pixels. */
const FULL_SCREEN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

/**
 * Works the direction of the surface seen by each pixel out of the depth image, in the
 * space of the camera, and stores it as a color (direction × 0.5 + 0.5), the form the
 * ambient occlusion pass of Three.js reads.
 *
 * The slope of the surface is measured toward the left or the right neighbor, and toward
 * the one above or below, whichever lies on the same surface as the pixel: the neighbor
 * whose own slope, carried on, lands closest to the depth of the pixel. Edges of voxels
 * therefore stay sharp instead of being rounded over two faces.
 */
const SURFACE_DIRECTION_FRAGMENT_SHADER = /* glsl */ `
uniform highp sampler2D tDepth;
uniform mat4 cameraProjectionMatrixInverse;
varying vec2 vUv;

float depthAt( ivec2 texel, ivec2 last ) {
	return texelFetch( tDepth, clamp( texel, ivec2( 0 ), last ), 0 ).r;
}

vec3 viewPosition( vec2 uv, float depth ) {
	vec4 clip = vec4( vec3( uv, depth ) * 2.0 - 1.0, 1.0 );
	vec4 view = cameraProjectionMatrixInverse * clip;
	return view.xyz / view.w;
}

void main() {
	vec2 size = vec2( textureSize( tDepth, 0 ) );
	ivec2 last = ivec2( size ) - 1;
	ivec2 texel = ivec2( vUv * size );
	float center = depthAt( texel, last );
	if ( center >= 1.0 ) {
		// Nothing there: any direction does, the occlusion pass skips these pixels.
		gl_FragColor = vec4( 0.5, 0.5, 1.0, 1.0 );
		return;
	}
	float left = depthAt( texel - ivec2( 1, 0 ), last );
	float right = depthAt( texel + ivec2( 1, 0 ), last );
	float below = depthAt( texel - ivec2( 0, 1 ), last );
	float above = depthAt( texel + ivec2( 0, 1 ), last );
	bool useLeft = abs( 2.0 * left - depthAt( texel - ivec2( 2, 0 ), last ) - center )
		< abs( 2.0 * right - depthAt( texel + ivec2( 2, 0 ), last ) - center );
	bool useBelow = abs( 2.0 * below - depthAt( texel - ivec2( 0, 2 ), last ) - center )
		< abs( 2.0 * above - depthAt( texel + ivec2( 0, 2 ), last ) - center );
	vec3 here = viewPosition( vUv, center );
	vec2 texelSize = 1.0 / size;
	vec3 alongX = useLeft
		? here - viewPosition( vUv - vec2( texelSize.x, 0.0 ), left )
		: viewPosition( vUv + vec2( texelSize.x, 0.0 ), right ) - here;
	vec3 alongY = useBelow
		? here - viewPosition( vUv - vec2( 0.0, texelSize.y ), below )
		: viewPosition( vUv + vec2( 0.0, texelSize.y ), above ) - here;
	gl_FragColor = vec4( normalize( cross( alongX, alongY ) ) * 0.5 + 0.5, 1.0 );
}`;

/**
 * Composes the final image. `toneMapping` and `linearToOutputTexel` are the functions the
 * renderer provides to every material drawn into the canvas: the preview is tone mapped
 * and encoded exactly as the editing view. The backdrop is laid behind after tone
 * mapping, as the renderer does with the background of a scene.
 */
const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D tModel;
uniform sampler2D tDepth;
uniform sampler2D tOcclusion;
uniform sampler2D tBackdrop;
uniform float occlusionIntensity;
uniform float depthTolerance;
varying vec2 vUv;

void main() {
	// The model image holds each color multiplied by the share of the pixel it covers.
	vec4 model = texture2D( tModel, vUv );
	float coverage = clamp( model.a, 0.0, 1.0 );
	vec3 color = coverage > 0.0 ? model.rgb / coverage : vec3( 0.0 );
	color *= mix( 1.0, texture2D( tOcclusion, vUv ).r, occlusionIntensity );
	#ifdef TONE_MAPPING
		color = toneMapping( color );
	#endif
	vec3 foreground = linearToOutputTexel( vec4( color, 1.0 ) ).rgb;
	vec3 background = linearToOutputTexel( vec4( texture2D( tBackdrop, vUv ).rgb, 1.0 ) ).rgb;
	gl_FragColor = vec4( mix( background, foreground, coverage ), 1.0 );

	// One depth per pixel, taken somewhere inside it: on a surface seen at an angle it
	// differs from the depth at the center by up to the slope over one pixel, hence the
	// tolerance, without which an overlay lying just over a face would flicker.
	float depth = texture2D( tDepth, vUv ).r;
	gl_FragDepth = min( depth + depthTolerance * fwidth( depth ), 1.0 );
}`;

/**
 * Creates the passes of the maquette preview for a viewport.
 *
 * - Model image: half-float colors (the lighting before tone mapping), multisampled to
 *   smooth the edges of the voxels, cleared to transparent, with a depth texture.
 * - Surface directions: one full-screen draw that reads that depth texture.
 * - Ambient occlusion: the GTAO pass of Three.js, fed with the depth and the directions,
 *   with a radius in voxels and its blur. Left to work the directions out by itself, its
 *   blur does it again for each of its samples, and that shader alone took over a second
 *   to compile; its noise is replaced by a fixed one, so that two viewports draw the
 *   same image of the same scene.
 * - Composition: one full-screen draw into the canvas.
 *
 * @param options - See {@link MaquettePipelineOptions}.
 * @returns The pipeline. Nothing is drawn, and no GPU resource is allocated, before the
 *   first `render`.
 * @throws Error when the ambient occlusion pass of Three.js does not have the shape this
 *   code relies on (after an upgrade of Three.js).
 */
export function createMaquettePipeline(
  options: MaquettePipelineOptions,
): MaquettePipeline {
  const { renderer, scene, camera, backdrop, width, height } = options;

  // 24 bits, as the depth buffer of the canvas the values are copied to.
  const depthTexture = new DepthTexture(width, height, UnsignedIntType);
  const modelTarget = new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    samples: MAQUETTE_SAMPLES,
    // Read pixel for pixel by the composition.
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthTexture,
    // The multisampled depth is of no use once it is resolved into the depth texture.
    storeMultisampledDepthBuffer: false,
  });

  // A direction per pixel: blending two of them would invent a third surface.
  const directionTarget = new WebGLRenderTarget(width, height, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: false,
  });
  const projectionInverse = new Matrix4();
  const directionMaterial = new ShaderMaterial({
    name: 'MaquetteSurfaceDirection',
    uniforms: {
      tDepth: { value: depthTexture },
      cameraProjectionMatrixInverse: { value: projectionInverse },
    },
    vertexShader: FULL_SCREEN_VERTEX_SHADER,
    fragmentShader: SURFACE_DIRECTION_FRAGMENT_SHADER,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });

  const occlusion = new GTAOPass(scene, camera, width, height, {
    depthTexture,
    normalTexture: directionTarget.texture,
  });
  // The pass only computes the occlusion; blending it is done by the composition.
  occlusion.output = GTAOPass.OUTPUT.Off;
  occlusion.updateGtaoMaterial({
    radius: SCREEN_OCCLUSION_RADIUS,
    thickness: SCREEN_OCCLUSION_THICKNESS,
    scale: SCREEN_OCCLUSION_CONTRAST,
    samples: SCREEN_OCCLUSION_SAMPLES,
  });
  occlusion.updatePdMaterial({
    radius: SCREEN_OCCLUSION_DENOISE_RADIUS,
    samples: SCREEN_OCCLUSION_DENOISE_SAMPLES,
  });
  const noiseUniform = occlusion.pdMaterial.uniforms.tNoise;
  if (noiseUniform === undefined) {
    throw new Error(
      'The ambient occlusion pass of Three.js has no "tNoise" uniform on its blur: check GTAOPass after the upgrade of Three.js.',
    );
  }
  occlusion.pdNoiseTexture.dispose();
  occlusion.pdNoiseTexture = createOcclusionNoiseTexture();
  noiseUniform.value = occlusion.pdNoiseTexture;

  const composite = new ShaderMaterial({
    name: 'MaquetteComposite',
    uniforms: {
      tModel: { value: modelTarget.texture },
      tDepth: { value: depthTexture },
      tOcclusion: { value: occlusion.gtaoMap },
      tBackdrop: { value: backdrop },
      occlusionIntensity: { value: SCREEN_OCCLUSION_INTENSITY },
      depthTolerance: { value: OVERLAY_DEPTH_TOLERANCE },
    },
    vertexShader: FULL_SCREEN_VERTEX_SHADER,
    fragmentShader: COMPOSITE_FRAGMENT_SHADER,
    // The depth of every pixel is replaced by the depth of the model.
    depthFunc: AlwaysDepth,
  });
  const quad = new FullScreenQuad(composite);
  const savedClearColor = new Color();

  return {
    setSize(newWidth, newHeight) {
      modelTarget.setSize(newWidth, newHeight);
      directionTarget.setSize(newWidth, newHeight);
      occlusion.setSize(newWidth, newHeight);
    },

    render() {
      // Transparent where nothing is drawn: the composition lays the backdrop there.
      renderer.getClearColor(savedClearColor);
      const savedClearAlpha = renderer.getClearAlpha();
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(modelTarget);
      renderer.render(scene, camera);
      renderer.setClearColor(savedClearColor, savedClearAlpha);

      projectionInverse.copy(camera.projectionMatrixInverse);
      quad.material = directionMaterial;
      renderer.setRenderTarget(directionTarget);
      quad.render(renderer);

      // With its output off, the pass reads and writes none of the two buffers it is given.
      occlusion.render(renderer, modelTarget, modelTarget, 0, false);

      quad.material = composite;
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },

    checkFirstImage(draw) {
      const failures: string[] = [];
      const { debug } = renderer;
      const previousHandler = debug.onShaderError;
      debug.onShaderError = (gl, program) => {
        failures.push(gl.getProgramInfoLog(program) ?? 'no detail from the driver');
      };
      try {
        draw();
      } finally {
        debug.onShaderError = previousHandler;
      }
      if (failures.length > 0) {
        throw new Error(
          `A shader of the maquette preview failed to compile: ${failures.join(' | ')}`,
        );
      }

      const gl = renderer.getContext();
      const images: readonly (readonly [string, WebGLRenderTarget])[] = [
        ['model', modelTarget],
        ['surface direction', directionTarget],
        ['ambient occlusion', occlusion.gtaoRenderTarget],
        ['ambient occlusion blur', occlusion.pdRenderTarget],
      ];
      try {
        for (const [name, target] of images) {
          renderer.setRenderTarget(target);
          const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
          if (status !== gl.FRAMEBUFFER_COMPLETE) {
            throw new Error(
              `The ${name} image of the maquette preview cannot be drawn into (framebuffer status 0x${status.toString(16)}): the graphics card does not support its format.`,
            );
          }
        }
      } finally {
        renderer.setRenderTarget(null);
      }
    },

    dispose() {
      modelTarget.dispose();
      depthTexture.dispose();
      directionTarget.dispose();
      directionMaterial.dispose();
      occlusion.dispose();
      // The pass leaves these two to its owner.
      occlusion.gtaoMaterial.dispose();
      occlusion.blendMaterial.dispose();
      composite.dispose();
      quad.dispose();
    },
  };
}
