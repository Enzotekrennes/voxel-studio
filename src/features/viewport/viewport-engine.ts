/**
 * Rendering engine of the editing view: owns the WebGL renderer, the orbit camera, the
 * stage and one mesh per voxel chunk, and keeps those meshes in step with the grid.
 * Exposes the `ViewportEngine` class. It is imperative on purpose and knows nothing about
 * React; `Viewport.tsx` mounts it in a canvas. It converts a pointer position into a ray
 * and draws the hover cursor and the mirror planes it is given, but picking voxels,
 * editing tools and the symmetry setting are not handled here: see the editing feature. It applies the step threshold it is given, but
 * step rules and replay live in the steps feature.
 */
import {
  AgXToneMapping,
  BufferAttribute,
  BufferGeometry,
  MOUSE,
  MathUtils,
  Mesh,
  PerspectiveCamera,
  Scene as RenderScene,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { ChunkCoord, Scene } from '../scene';

import { meshChunk } from './chunk-mesher';
import { applyCameraMove, matchCameraKey } from './keyboard-camera';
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
  MAX_PIXEL_RATIO,
  TABLE_SIZE_FACTOR,
  TONE_MAPPING_EXPOSURE,
} from './render-config';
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
  createVoxelMaterial,
  type VoxelMaterial,
} from './voxel-material';

/**
 * Height of the orbit target, as a fraction of the scene height: models stand on the
 * table and rarely fill the grid, so the camera aims at the lower part of the volume.
 */
const CAMERA_TARGET_HEIGHT_FACTOR = 0.25;

/**
 * Draws a scene in a canvas and lets the user orbit around it.
 *
 * Rendering is on demand: a frame is drawn only after something changed (camera move,
 * chunk update, step threshold, resize). The scene is static most of the time, so a
 * continuous loop would redraw identical frames and keep the GPU busy for nothing.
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
  private readonly chunkMeshes = new Map<string, Mesh>();
  private frameRequest: number | null = null;
  private disposed = false;

  /**
   * Creates the engine, meshes every chunk of the scene and draws a first frame.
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

    const colors = readSceneColors();
    this.stage = createStage(size, colors);
    this.renderScene.background = this.stage.backdrop;
    this.renderScene.add(this.stage.group);
    this.cursor = createVoxelCursor(colors);
    this.renderScene.add(this.cursor.object);
    this.symmetryPlanes = createSymmetryPlanes(size, colors);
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

  /**
   * Meshes again the chunks modified since the last call, and only those, then
   * acknowledges them on the grid. Call it after voxels were written.
   *
   * @remarks Replaces the geometry of each modified chunk (the previous one is released)
   *   and schedules a frame when at least one chunk changed.
   */
  syncChunks(): void {
    const dirty = this.scene.grid.listDirtyChunks();
    if (dirty.length === 0) return;
    for (const coord of dirty) this.remeshChunk(coord);
    this.scene.grid.acknowledgeDirtyChunks(dirty);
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
    this.requestRender();
  }

  /**
   * Sets the step threshold of the replay: voxels of a later step are hidden, and no
   * longer shade their neighbors, without meshing anything again.
   *
   * @param step - Last visible build step. 0 hides every voxel; `ALL_STEPS_VISIBLE` (the
   *   default) shows them all.
   * @remarks Schedules a frame.
   */
  setMaxVisibleStep(step: number): void {
    this.voxelMaterial.maxVisibleStep.value = step;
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
   * hides it.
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
   * others. All hidden by default.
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
    // The page lays the canvas out; the renderer must not write its CSS size.
    this.renderer.setSize(width, height, false);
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
      this.renderer.render(this.renderScene, this.camera);
    });
  };

  /**
   * Stops rendering and releases everything the engine created: pending frame, camera
   * listeners on the canvas, chunk geometries, materials, textures and the renderer's
   * GPU resources. The canvas itself and its WebGL context are left to the page, so a
   * new engine can be created on the same canvas. The engine must not be used afterwards.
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
    this.voxelMaterial.material.dispose();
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
   * Replaces the mesh of one chunk by a fresh meshing of the grid; a chunk that shows no
   * face ends up with no mesh at all. The previous geometry is released.
   */
  private remeshChunk(coord: ChunkCoord): void {
    const key = `${String(coord.cx)},${String(coord.cy)},${String(coord.cz)}`;
    const data = meshChunk(this.scene.grid, this.scene.palette, coord);
    const existing = this.chunkMeshes.get(key);

    if (data.faceCount === 0) {
      if (existing !== undefined) {
        this.renderScene.remove(existing);
        existing.geometry.dispose();
        this.chunkMeshes.delete(key);
      }
      return;
    }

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
    const mesh = new Mesh(geometry, this.voxelMaterial.material);
    this.chunkMeshes.set(key, mesh);
    this.renderScene.add(mesh);
  }
}
