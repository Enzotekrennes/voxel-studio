/**
 * Rendering engine of the viewport: owns the WebGL renderer, the orbit camera, the stage
 * and one mesh per voxel chunk, keeps those meshes in step with the grid, and draws them
 * in one of two render modes, the editing view or the maquette preview. It also captures
 * the viewport as a PNG image.
 * Exposes the `ViewportEngine` class. It is imperative on purpose and knows nothing about
 * React; `Viewport.tsx` mounts it in a canvas. It converts a pointer position into a ray
 * and draws the hover cursor and the mirror planes it is given, but picking voxels,
 * editing tools and the symmetry setting are not handled here: see the editing feature.
 * It applies the step threshold it is given, but step rules and replay live in the steps
 * feature. The passes of the maquette preview live in `maquette/`; which mode the user
 * chose is kept by `maquette/render-mode-store.ts`.
 */
import {
  AgXToneMapping,
  BufferAttribute,
  BufferGeometry,
  Color,
  MOUSE,
  MathUtils,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Scene as RenderScene,
  Vector2,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { ChunkCoord, Scene } from '../scene';

import { meshChunk } from './chunk-mesher';
import { applyCameraMove, matchCameraKey } from './keyboard-camera';
import { addBevel } from './maquette/bevel';
import {
  computeCaptureSize,
  type CaptureScale,
  type ImageSize,
} from './maquette/capture-size';
import {
  createMaquettePipeline,
  type MaquettePipeline,
} from './maquette/maquette-pipeline';
import {
  MAQUETTE_AVAILABLE,
  probeMaquetteSupport,
  readMaquetteCapabilities,
  type MaquetteAvailability,
  type MaquetteUnavailableReason,
} from './maquette/maquette-support';
import { boundsByStep, boundsUpToStep, type StepBounds } from './maquette/model-bounds';
import { snapshotCanvasAsPng, type PngCapture } from './maquette/png-capture';
import type { RenderMode } from './maquette/render-mode-store';
import { pointerRay, type PointerRay } from './pointer-ray';
import {
  CAMERA_FOV_DEGREES,
  CAMERA_MAX_DISTANCE_FACTOR,
  CAMERA_MAX_POLAR_DEGREES,
  CAMERA_MIN_DISTANCE,
  CAMERA_NEAR,
  CAMERA_START_AZIMUTH_DEGREES,
  CAMERA_START_DISTANCE_FACTOR,
  CAMERA_START_ELEVATION_DEGREES,
  CAMERA_TARGET_HEIGHT_FACTOR,
  CAPTURE_MAX_PIXELS,
  MAX_PIXEL_RATIO,
  TABLE_SIZE_FACTOR,
  TONE_MAPPING_EXPOSURE,
} from './render-config';
import {
  GUIDE_LAYER,
  MODEL_LAYER,
  OVERLAY_LAYER,
  setLayer,
  showLayers,
} from './render-layers';
import { readSceneColors } from './scene-colors';
import { createStage, type Stage } from './stage';
import {
  createSymmetryPlanes,
  type SymmetryPlaneAxes,
  type SymmetryPlanes,
} from './symmetry-planes';
import {
  createVoxelCursor,
  type CursorAppearance,
  type VoxelCursor,
} from './voxel-cursor';
import {
  OCCLUDER_STEPS_ATTRIBUTE,
  STEP_ATTRIBUTE,
  createVoxelDepthMaterial,
  createVoxelMaterial,
  type VoxelMaterial,
} from './voxel-material';

/** Layers drawn by the editing view on screen: everything. */
const EDIT_VIEW_LAYERS: readonly number[] = [MODEL_LAYER, GUIDE_LAYER, OVERLAY_LAYER];

/** Layers of a captured image, and of the image the maquette preview works on. */
const MODEL_LAYERS: readonly number[] = [MODEL_LAYER];

/** Layers drawn over the maquette preview on screen. */
const OVERLAY_LAYERS: readonly number[] = [OVERLAY_LAYER];

/**
 * Draws a scene in a canvas and lets the user orbit around it.
 *
 * Rendering is on demand: a frame is drawn only after something changed (camera move,
 * chunk update, step threshold, render mode, resize). The scene is static most of the
 * time, so a continuous loop would redraw identical frames and keep the GPU busy for
 * nothing.
 *
 * Two render modes show the same scene with the same camera, and editing works in both:
 * - `edit` (at start): flat lighting, grid and axis lines, one draw into the canvas.
 * - `maquette`: the model on its table with the soft shadows of the key light, screen
 *   space ambient occlusion and beveled voxels, without grid nor axes; the hover cursor
 *   and the mirror planes are drawn over it. Its passes are created the first time it is
 *   asked for. On a graphics card that cannot run it, the engine stays in the editing
 *   view and says why (see {@link ViewportEngine.maquetteAvailability}); when a later
 *   frame of the preview cannot be drawn, the engine goes back to the editing view the
 *   same way (see {@link ViewportEngine.onMaquetteLost}).
 *
 * Mouse: right drag orbits, middle drag (or Shift + right drag) pans, the wheel zooms.
 * The left button is left free for the editing tools.
 * Keyboard, while the canvas has the focus: arrows orbit, Shift + arrows pan, + and −
 * zoom (see `keyboard-camera.ts`).
 */
export class ViewportEngine {
  /** Scene the engine draws. */
  readonly scene: Scene;

  /** Canvas the engine draws into; pointer listeners of the editing tools attach to it. */
  readonly canvas: HTMLCanvasElement;

  private readonly renderer: WebGLRenderer;
  private readonly renderScene = new RenderScene();
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly stage: Stage;
  private readonly cursor: VoxelCursor;
  private readonly symmetryPlanes: SymmetryPlanes;
  private readonly voxelMaterial: VoxelMaterial = createVoxelMaterial();
  /** Voxel material of the maquette preview: beveled, hiding the same steps. */
  private readonly maquetteMaterial: VoxelMaterial = createVoxelMaterial({
    maxVisibleStep: this.voxelMaterial.maxVisibleStep,
    extendShader: addBevel,
    variant: 'maquette',
  });
  /** What the chunks are drawn with into the shadow map: hides the same steps too. */
  private readonly shadowMaterial = createVoxelDepthMaterial(
    this.voxelMaterial.maxVisibleStep,
  );
  private readonly chunkMeshes = new Map<string, Mesh>();
  /** Box of the voxels of each build step, for each chunk that has a mesh. */
  private readonly chunkBounds = new Map<string, readonly StepBounds[]>();
  private readonly bufferSize = new Vector2();
  /** Clear color of the renderer, read before a frame of the preview changes it. */
  private readonly clearColor = new Color();
  /** Functions to call when the preview shown on screen stops working. */
  private readonly maquetteLostListeners = new Set<() => void>();
  /** Passes of the maquette preview, once it was asked for and could start. */
  private pipeline: MaquettePipeline | null = null;
  private availability: MaquetteAvailability = MAQUETTE_AVAILABLE;
  /** Mode shown on screen. */
  private mode: RenderMode = 'edit';
  /**
   * Rendering the objects of the scene are set up for: `mode`, except while an image is
   * captured in the other one.
   */
  private rendering: RenderMode = 'edit';
  /** Whether the voxels or the threshold changed since the shadow map was drawn. */
  private shadowsOutdated = true;
  private frameRequest: number | null = null;
  private disposed = false;

  /**
   * Creates the engine, meshes every chunk of the scene and draws a first frame, in the
   * editing view.
   *
   * @param canvas - Canvas to draw into. Its CSS size is left to the page; call
   *   {@link ViewportEngine.resize} with its displayed size.
   * @param scene - Scene to show. The engine reads it and acknowledges the modified
   *   flags of its chunks; it never writes voxels.
   * @throws Error when WebGL 2 is unavailable (check `isWebGL2Available` first), or when
   *   a `--scene-*` design token is missing.
   */
  constructor(canvas: HTMLCanvasElement, scene: Scene) {
    this.scene = scene;
    this.canvas = canvas;
    const { size } = scene.grid;
    const largestSide = Math.max(size.x, size.y, size.z);

    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    // Percentage-closer filtering: the soft shadow edges of the preview. The shadow map
    // is only drawn in the maquette preview, and only when the model changed: the light
    // does not move, so orbiting reuses it.
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    const colors = readSceneColors();
    this.stage = createStage(size, colors);
    this.renderScene.background = this.stage.backdrop;
    this.renderScene.add(this.stage.group);
    this.cursor = createVoxelCursor(colors);
    setLayer(this.cursor.object, OVERLAY_LAYER);
    this.renderScene.add(this.cursor.object);
    this.symmetryPlanes = createSymmetryPlanes(size, colors);
    setLayer(this.symmetryPlanes.object, OVERLAY_LAYER);
    this.renderScene.add(this.symmetryPlanes.object);

    this.camera = new PerspectiveCamera(
      CAMERA_FOV_DEGREES,
      1,
      CAMERA_NEAR,
      // Far enough to see the whole table from the farthest orbit distance.
      largestSide * (TABLE_SIZE_FACTOR + CAMERA_MAX_DISTANCE_FACTOR),
    );
    const azimuth = MathUtils.degToRad(CAMERA_START_AZIMUTH_DEGREES);
    const elevation = MathUtils.degToRad(CAMERA_START_ELEVATION_DEGREES);
    const distance = largestSide * CAMERA_START_DISTANCE_FACTOR;
    const targetX = size.x / 2;
    const targetY = size.y * CAMERA_TARGET_HEIGHT_FACTOR;
    const targetZ = size.z / 2;
    this.camera.position.set(
      targetX + distance * Math.sin(azimuth) * Math.cos(elevation),
      targetY + distance * Math.sin(elevation),
      targetZ + distance * Math.cos(azimuth) * Math.cos(elevation),
    );

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(targetX, targetY, targetZ);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.ROTATE };
    this.controls.minDistance = CAMERA_MIN_DISTANCE;
    this.controls.maxDistance = largestSide * CAMERA_MAX_DISTANCE_FACTOR;
    this.controls.maxPolarAngle = MathUtils.degToRad(CAMERA_MAX_POLAR_DEGREES);
    this.controls.addEventListener('change', this.requestRender);
    this.controls.update();
    canvas.addEventListener('keydown', this.onKeyDown);

    this.rebuildAllChunks();
  }

  /** Render mode shown on screen; `edit` at start. */
  get renderMode(): RenderMode {
    return this.mode;
  }

  /**
   * Whether the maquette preview can run on this viewport, with the reason when it
   * cannot. Nothing is probed before the preview is first asked for, by
   * {@link ViewportEngine.setRenderMode} or by a capture: until then the answer is
   * "available". It also becomes unavailable when a frame of the preview cannot be
   * drawn. Once unavailable, it stays so for the life of the engine.
   */
  get maquetteAvailability(): MaquetteAvailability {
    return this.availability;
  }

  /**
   * Shows the scene in a render mode. The camera, the step threshold, the cursor and the
   * mirror planes are kept.
   *
   * The first request for the maquette preview creates its passes and draws a first
   * image to check them, which can take a moment. When the graphics card lacks a
   * capability the preview needs, or when that first image fails, the engine stays in
   * the editing view and {@link ViewportEngine.maquetteAvailability} tells why; the
   * failure is logged, never thrown.
   *
   * @param mode - Mode to show.
   * @returns The mode shown after the call: `edit` when the maquette preview was asked
   *   for and cannot run.
   * @remarks Schedules a frame.
   */
  setRenderMode(mode: RenderMode): RenderMode {
    if (this.disposed) return this.mode;
    const granted: RenderMode =
      mode === 'maquette' && !this.startMaquette() ? 'edit' : mode;
    if (granted !== this.mode) {
      this.mode = granted;
      this.applyRendering(granted);
    }
    // Also after a failed start: its test image must not stay in the canvas.
    this.requestRender();
    return this.mode;
  }

  /**
   * Registers a function called when the maquette preview stops working while it is the
   * mode shown: a frame of it could not be drawn (the graphics driver threw). When the
   * function is called, the engine has released the preview, is back in the editing
   * view, has drawn it, and {@link ViewportEngine.maquetteAvailability} carries the
   * reason. A preview that fails to start is not announced here:
   * {@link ViewportEngine.setRenderMode} returns `edit` instead.
   *
   * @param listener - Function to call.
   * @returns A function that removes the listener.
   */
  onMaquetteLost(listener: () => void): () => void {
    this.maquetteLostListeners.add(listener);
    return () => {
      this.maquetteLostListeners.delete(listener);
    };
  }

  /**
   * Captures the scene as a PNG image, rendered as the maquette preview whatever the
   * mode shown, from the current camera, at the current step threshold, without grid,
   * axes, hover cursor, tool preview nor mirror planes. When the maquette preview cannot
   * run, or fails on this very image, the image is the editing view, without those
   * either, on a plain table.
   *
   * @param scale - Size of the image relative to the pixels of the viewport: 1 (the
   *   default) or 2. The size is reduced, proportions kept, when it exceeds what the
   *   graphics card draws or `CAPTURE_MAX_PIXELS`.
   * @returns The PNG file with its size and how it was rendered.
   * @throws Error (rejected promise) when the engine is disposed, when the canvas has no
   *   pixel, or when the browser cannot provide or encode an image of that size.
   * @remarks The image is drawn into the canvas, at the size of the capture, and the
   *   frame of the screen is drawn again before the browser shows anything: the mode
   *   shown, the camera and the size of the canvas are the same after the call. The
   *   first capture may have to start the maquette preview (see
   *   {@link ViewportEngine.setRenderMode}).
   */
  async capturePng(scale: CaptureScale = 1): Promise<PngCapture> {
    if (this.disposed) {
      throw new Error('Cannot capture the viewport: its engine is disposed.');
    }
    const { renderer, camera } = this;
    let rendering: RenderMode = this.startMaquette() ? 'maquette' : 'edit';
    const screen = this.readBufferSize();
    const size = computeCaptureSize(screen, scale, this.readCaptureLimits());
    const resized = size.width !== screen.width || size.height !== screen.height;
    const cssSize = renderer.getSize(new Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const { aspect } = camera;

    let snapshot: Promise<Blob>;
    try {
      if (rendering !== this.rendering) this.applyRendering(rendering);
      if (resized) {
        this.setBufferSize(size.width, size.height, 1);
        const gl = renderer.getContext();
        if (
          gl.drawingBufferWidth !== size.width ||
          gl.drawingBufferHeight !== size.height
        ) {
          throw new Error(
            `The browser did not provide a ${String(size.width)} × ${String(size.height)} drawing buffer for the capture (got ${String(gl.drawingBufferWidth)} × ${String(gl.drawingBufferHeight)}).`,
          );
        }
        // A reduced size may differ from the proportions of the viewport by a pixel.
        camera.aspect = size.width / size.height;
        camera.updateProjectionMatrix();
      }
      this.drawFrame(false);
      // A preview that failed on this image left the editing view in the canvas.
      rendering = this.rendering;
      snapshot = snapshotCanvasAsPng(this.canvas);
    } finally {
      // Back to what the screen shows, in the same task: the capture is never displayed.
      if (resized) {
        this.setBufferSize(cssSize.x, cssSize.y, pixelRatio);
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      if (this.rendering !== this.mode) this.applyRendering(this.mode);
      this.drawFrame(true);
    }
    return { blob: await snapshot, width: size.width, height: size.height, rendering };
  }

  /**
   * Meshes again the chunks modified since the last call, and only those, then
   * acknowledges them on the grid. Call it after voxels were written.
   *
   * @remarks Replaces the geometry of each modified chunk (the previous one is released)
   *   and schedules a frame when at least one chunk changed; in the maquette preview,
   *   that frame draws the shadows again.
   */
  syncChunks(): void {
    const dirty = this.scene.grid.listDirtyChunks();
    if (dirty.length === 0) return;
    for (const coord of dirty) this.remeshChunk(coord);
    this.scene.grid.acknowledgeDirtyChunks(dirty);
    this.shadowsOutdated = true;
    this.requestRender();
  }

  /**
   * Meshes every chunk of the scene again, modified or not. Call it after a palette color
   * changed: colors are baked into the vertices, and a palette edit flags no chunk.
   *
   * @remarks Releases the previous geometries, acknowledges every modified chunk and
   *   schedules a frame.
   */
  rebuildAllChunks(): void {
    const { grid } = this.scene;
    for (let cz = 0; cz < grid.chunkCounts.z; cz += 1) {
      for (let cy = 0; cy < grid.chunkCounts.y; cy += 1) {
        for (let cx = 0; cx < grid.chunkCounts.x; cx += 1) {
          this.remeshChunk({ cx, cy, cz });
        }
      }
    }
    grid.acknowledgeDirtyChunks(grid.listDirtyChunks());
    this.shadowsOutdated = true;
    this.requestRender();
  }

  /**
   * Sets the step threshold of the replay: voxels of a later step are hidden, and no
   * longer shade their neighbors, without meshing anything again. In the maquette
   * preview they cast no shadow and occlude nothing either: every draw of the chunks
   * reads this threshold.
   *
   * @param step - Last visible build step. 0 hides every voxel; `ALL_STEPS_VISIBLE` (the
   *   default) shows them all.
   * @remarks Schedules a frame.
   */
  setMaxVisibleStep(step: number): void {
    this.voxelMaterial.maxVisibleStep.value = step;
    this.shadowsOutdated = true;
    this.requestRender();
  }

  /**
   * Computes the ray that goes from the camera through a pointer position, for picking.
   *
   * @param clientX - Pointer position from the left of the window, in CSS pixels (the
   *   `clientX` of a pointer event).
   * @param clientY - Pointer position from the top of the window, in CSS pixels.
   * @returns The ray in scene units (1 unit = 1 voxel), for the current camera; `null`
   *   when the canvas has no displayed size.
   */
  pointerRay(clientX: number, clientY: number): PointerRay | null {
    // The camera may have moved since the last frame was drawn.
    this.camera.updateMatrixWorld();
    return pointerRay(this.camera, this.canvas.getBoundingClientRect(), clientX, clientY);
  }

  /**
   * Registers a function called each time the camera moves: orbit, zoom or pan, from the
   * mouse or the keyboard. What is under a still pointer changes then.
   *
   * @param listener - Function to call after each camera move.
   * @returns A function that removes the listener.
   */
  onCameraChange(listener: () => void): () => void {
    this.controls.addEventListener('change', listener);
    return () => {
      this.controls.removeEventListener('change', listener);
    };
  }

  /**
   * Shows the hover cursor on a cell or a block of cells, with its mirror images, or
   * hides it. Drawn in both render modes, never in a capture.
   *
   * @param appearance - Cells and look of the cursor; `null` hides it.
   * @remarks Schedules a frame.
   */
  setCursor(appearance: CursorAppearance | null): void {
    if (appearance === null) this.cursor.hide();
    else this.cursor.show(appearance);
    this.requestRender();
  }

  /**
   * Shows the mirror planes of the given axes at the center of the grid and hides the
   * others. All hidden by default. Drawn in both render modes, never in a capture.
   *
   * @param axes - Axes whose mirror plane is visible.
   * @remarks Schedules a frame.
   */
  setSymmetryPlanes(axes: SymmetryPlaneAxes): void {
    this.symmetryPlanes.show(axes);
    this.requestRender();
  }

  /**
   * Adapts the drawing buffer and the camera to the displayed size of the canvas.
   *
   * @param width - Displayed width of the canvas, in CSS pixels.
   * @param height - Displayed height of the canvas, in CSS pixels.
   * @remarks Ignored while a dimension is 0 (hidden canvas). Schedules a frame.
   */
  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.setBufferSize(width, height, this.renderer.getPixelRatio());
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /**
   * Schedules one frame on the next display refresh. Several calls before that refresh
   * draw a single frame. Does nothing once the engine is disposed.
   */
  readonly requestRender = (): void => {
    if (this.disposed || this.frameRequest !== null) return;
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = null;
      this.drawFrame(true);
    });
  };

  /**
   * Stops rendering and releases everything the engine created: pending frame, camera
   * listeners on the canvas, chunk geometries, materials, textures, the passes of the
   * maquette preview and the renderer's GPU resources. The canvas itself and its WebGL
   * context are left to the page, so a new engine can be created on the same canvas. The
   * engine must not be used afterwards.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    this.frameRequest = null;
    this.canvas.removeEventListener('keydown', this.onKeyDown);
    this.controls.removeEventListener('change', this.requestRender);
    this.controls.dispose();
    for (const mesh of this.chunkMeshes.values()) mesh.geometry.dispose();
    this.chunkMeshes.clear();
    this.chunkBounds.clear();
    this.maquetteLostListeners.clear();
    this.voxelMaterial.material.dispose();
    this.maquetteMaterial.material.dispose();
    this.shadowMaterial.dispose();
    this.pipeline?.dispose();
    this.pipeline = null;
    this.stage.dispose();
    this.cursor.dispose();
    this.symmetryPlanes.dispose();
    this.renderScene.clear();
    this.renderer.dispose();
  }

  /**
   * Moves the camera for a camera key pressed while the canvas has the focus, and keeps
   * the key from scrolling the page. Other keys are left alone.
   */
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const move = matchCameraKey(event);
    if (move === null) return;
    event.preventDefault();
    applyCameraMove(this.camera, this.controls.target, move, {
      minDistance: this.controls.minDistance,
      maxDistance: this.controls.maxDistance,
      maxPolarAngle: this.controls.maxPolarAngle,
    });
    // Aims the camera at the target again and notifies the camera listeners.
    this.controls.update();
  };

  /**
   * Draws one frame now, in the rendering the objects of the scene are set up for.
   *
   * A frame of the maquette preview that cannot be drawn (the graphics driver throws) is
   * the last one: the failure is logged, the preview is released and marked unavailable,
   * the engine goes back to the editing view and the frame is drawn again as that view.
   * The listeners of {@link ViewportEngine.onMaquetteLost} are then called, when the
   * preview was the mode shown and not only the rendering of a capture.
   *
   * @param overlays - Whether to draw what only helps editing: the guides (editing view)
   *   and the overlays. `false` for a captured image.
   */
  private drawFrame(overlays: boolean): void {
    if (this.rendering === 'edit' || this.pipeline === null) {
      this.drawEditFrame(overlays);
      return;
    }
    try {
      this.drawMaquetteFrame(overlays);
      return;
    } catch (error) {
      console.error(
        'A frame of the maquette preview could not be drawn; the viewport goes back to the editing view.',
        error,
      );
    }
    const shown = this.mode === 'maquette';
    this.releaseMaquette('drawing-failed');
    this.mode = 'edit';
    this.applyRendering('edit');
    this.drawEditFrame(overlays);
    if (!shown) return;
    for (const listener of [...this.maquetteLostListeners]) listener();
  }

  /**
   * Draws one frame of the editing view into the canvas.
   *
   * @param overlays - See {@link ViewportEngine.drawFrame}.
   */
  private drawEditFrame(overlays: boolean): void {
    showLayers(this.camera, overlays ? EDIT_VIEW_LAYERS : MODEL_LAYERS);
    this.renderer.render(this.renderScene, this.camera);
  }

  /**
   * Draws one frame of the maquette preview into the canvas, the shadow map first when
   * the voxels shown changed since it was drawn: it is then aimed at them again.
   *
   * @param overlays - See {@link ViewportEngine.drawFrame}.
   * @throws Whatever a draw of the preview throws. The renderer is put back first: it
   *   draws into the canvas again, and clears as it did before the frame.
   */
  private drawMaquetteFrame(overlays: boolean): void {
    const { renderer, renderScene, camera, pipeline } = this;
    if (pipeline === null) return;
    const clearColor = renderer.getClearColor(this.clearColor);
    const clearAlpha = renderer.getClearAlpha();
    const { autoClear } = renderer;
    try {
      if (this.shadowsOutdated) {
        this.stage.frameShadowOn(
          boundsUpToStep(
            this.chunkBounds.values(),
            this.voxelMaterial.maxVisibleStep.value,
          ),
        );
        renderer.shadowMap.needsUpdate = true;
        this.shadowsOutdated = false;
      }
      showLayers(camera, MODEL_LAYERS);
      pipeline.render();
      if (!overlays) return;
      // Over the image of the pipeline, tested against the depth it left in the canvas.
      showLayers(camera, OVERLAY_LAYERS);
      renderer.autoClear = false;
      renderer.render(renderScene, camera);
      renderer.autoClear = true;
    } catch (error) {
      // A draw that throws stops between two passes: the renderer is still aimed at an
      // image of the preview, with the clearing of that pass. Left so, the editing view
      // would be drawn as that image is, without tone mapping nor output encoding.
      renderer.setRenderTarget(null);
      renderer.setClearColor(clearColor, clearAlpha);
      renderer.autoClear = autoClear;
      throw error;
    }
  }

  /**
   * Releases the passes of the maquette preview and records why it cannot run anymore.
   * The objects of the scene and the mode shown are left to the caller.
   *
   * @param reason - Why the preview is given up.
   */
  private releaseMaquette(reason: MaquetteUnavailableReason): void {
    this.pipeline?.dispose();
    this.pipeline = null;
    this.availability = { available: false, reason };
  }

  /**
   * Sets the objects of the scene up for a rendering: material of the chunk meshes,
   * shadows, depth of the table and backdrop. Draws nothing.
   */
  private applyRendering(rendering: RenderMode): void {
    const maquette = rendering === 'maquette';
    const { material } = maquette ? this.maquetteMaterial : this.voxelMaterial;
    for (const mesh of this.chunkMeshes.values()) mesh.material = material;
    this.stage.setMaquetteRendering(maquette);
    this.renderer.shadowMap.enabled = maquette;
    // In the preview, the pipeline lays the backdrop behind the model itself.
    this.renderScene.background = maquette ? null : this.stage.backdrop;
    // Voxels may have changed while the shadows were not drawn.
    this.shadowsOutdated = true;
    this.rendering = rendering;
  }

  /**
   * Makes sure the passes of the maquette preview exist, creating and checking them on
   * first use. The objects of the scene are left as they were; when the start fails,
   * even by an exception thrown in the middle of the first draw, so is the renderer
   * (see {@link ViewportEngine.drawMaquetteFrame}).
   *
   * @returns `true` when the preview can be drawn. `false` when it cannot run on this
   *   graphics card: the reason is then in `availability`, and the failure was logged.
   */
  private startMaquette(): boolean {
    if (this.pipeline !== null) return true;
    if (!this.availability.available) return false;
    const support = probeMaquetteSupport(readMaquetteCapabilities(this.renderer));
    if (!support.available) {
      this.availability = support;
      return false;
    }

    const shown = this.rendering;
    try {
      const size = this.readBufferSize();
      this.pipeline = createMaquettePipeline({
        renderer: this.renderer,
        scene: this.renderScene,
        camera: this.camera,
        backdrop: this.stage.backdrop,
        width: size.width,
        height: size.height,
      });
      this.applyRendering('maquette');
      this.pipeline.checkFirstImage(() => {
        this.drawMaquetteFrame(false);
      });
      return true;
    } catch (error) {
      console.error(
        'The maquette preview could not start; the viewport stays in the editing view.',
        error,
      );
      this.releaseMaquette('initialization-failed');
      return false;
    } finally {
      this.applyRendering(shown);
    }
  }

  /** Reads the size of the drawing buffer of the canvas, in pixels. */
  private readBufferSize(): ImageSize {
    const { x, y } = this.renderer.getDrawingBufferSize(this.bufferSize);
    return { width: x, height: y };
  }

  /**
   * Sizes the drawing buffer of the canvas, and the passes of the maquette preview with
   * it. The page lays the canvas out: its CSS size is never written.
   *
   * @param width - Width in CSS pixels.
   * @param height - Height in CSS pixels.
   * @param pixelRatio - Number of pixels of the buffer per CSS pixel.
   */
  private setBufferSize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setDrawingBufferSize(width, height, pixelRatio);
    const size = this.readBufferSize();
    this.pipeline?.setSize(size.width, size.height);
  }

  /** Reads what bounds the size of a capture on this graphics card. */
  private readCaptureLimits(): { maxDimension: number; maxPixels: number } {
    const gl = this.renderer.getContext();
    const renderbufferLimit: unknown = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    return {
      maxDimension: Math.min(
        this.renderer.capabilities.maxTextureSize,
        typeof renderbufferLimit === 'number' ? renderbufferLimit : Infinity,
      ),
      maxPixels: CAPTURE_MAX_PIXELS,
    };
  }

  /**
   * Replaces the mesh of one chunk by a fresh meshing of the grid; a chunk that shows no
   * face ends up with no mesh at all. The previous geometry is released. The box of the
   * voxels of each build step of the chunk is kept with it, for the shadow map.
   */
  private remeshChunk(coord: ChunkCoord): void {
    const key = `${String(coord.cx)},${String(coord.cy)},${String(coord.cz)}`;
    const data = meshChunk(this.scene.grid, this.scene.palette, coord);
    const existing = this.chunkMeshes.get(key);

    if (data.faceCount === 0) {
      this.chunkBounds.delete(key);
      if (existing !== undefined) {
        this.renderScene.remove(existing);
        existing.geometry.dispose();
        this.chunkMeshes.delete(key);
      }
      return;
    }
    this.chunkBounds.set(key, boundsByStep(data.positions, data.steps));

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
    geometry.setAttribute('color', new BufferAttribute(data.colors, 3));
    geometry.setAttribute(STEP_ATTRIBUTE, new BufferAttribute(data.steps, 1));
    geometry.setAttribute(
      OCCLUDER_STEPS_ATTRIBUTE,
      new BufferAttribute(data.occluderSteps, 3),
    );
    geometry.setIndex(new BufferAttribute(data.indices, 1));
    // Needed for frustum culling: chunks outside the view are skipped.
    geometry.computeBoundingSphere();

    if (existing !== undefined) {
      existing.geometry.dispose();
      existing.geometry = geometry;
      return;
    }
    const { material } =
      this.rendering === 'maquette' ? this.maquetteMaterial : this.voxelMaterial;
    const mesh = new Mesh(geometry, material);
    // Only used while the renderer draws shadows, in the maquette preview. The shadow
    // map needs the material that knows the step threshold, not the renderer's own.
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = this.shadowMaterial;
    this.chunkMeshes.set(key, mesh);
    this.renderScene.add(mesh);
  }
}
