/**
 * Stage of the viewport: everything around the voxels. Builds the radial backdrop, the
 * table top with the grid footprint, the grid lines, the axis lines and the lights, and
 * prepares what the maquette preview adds to them: the shadow of the key light, fitted to
 * the scene, and the depth of the table, which the screen-space ambient occlusion reads.
 * Exposes `createStage` and the `Stage` it returns. Voxel meshes, camera, renderer and
 * the choice of what each render mode draws are handled by `viewport-engine.ts`.
 */
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';

import type { Vec3 } from '../scene';

import { fitShadowFrustum } from './maquette/shadow-frustum';
import {
  AXIS_OPACITY,
  FILL_LIGHT_INTENSITY,
  GRADIENT_TEXTURE_SIZE,
  GRID_MAJOR_INTERVAL,
  GRID_MAJOR_OPACITY,
  GRID_MINOR_OPACITY,
  KEY_LIGHT_AZIMUTH_DEGREES,
  KEY_LIGHT_ELEVATION_DEGREES,
  KEY_LIGHT_INTENSITY,
  SHADOW_BIAS,
  SHADOW_FRUSTUM_MARGIN,
  SHADOW_INTENSITY,
  SHADOW_MAP_SIZE,
  SHADOW_RADIUS,
  TABLE_FADE_START,
  TABLE_ROUGHNESS,
  TABLE_SIZE_FACTOR,
} from './render-config';
import { GUIDE_LAYER, setLayer } from './render-layers';
import type { SceneColors } from './scene-colors';

/** The objects that dress the scene around the voxels. */
export interface Stage {
  /**
   * Table, footprint, grid, axes and lights, to add to the rendered scene. The table and
   * its footprint are on the model layer, the grid and the axes on the guide layer (see
   * `render-layers.ts`); the lights shine on every layer.
   */
  readonly group: Group;
  /**
   * Backdrop texture, to set as the background of the rendered scene (editing view) or
   * to lay behind the model (maquette preview).
   */
  readonly backdrop: Texture;
  /**
   * Prepares the stage for one of the two renderings.
   *
   * @param enabled - `true` for the maquette preview: the key light casts shadows and
   *   the table writes its depth, so that the voxels standing on it darken it where
   *   they touch it. `false` (the state of a new stage) for the editing view: no shadow,
   *   and nothing lying on the table plane writes depth.
   * @remarks The shadows are only drawn while the renderer has its shadow map enabled.
   */
  setMaquetteRendering(enabled: boolean): void;
  /**
   * Releases the GPU resources of the stage (geometries, materials, textures and the
   * shadow map).
   */
  dispose(): void;
}

// The flat layers all lie on the table plane and do not write depth; this order draws
// them back to front, after the opaque voxels, so they never flicker against each other.
const RENDER_ORDER_TABLE = 1;
const RENDER_ORDER_FOOTPRINT = 2;
// The depth of the table is written once its colors are drawn: lying in the same plane,
// the footprint would otherwise fight with it for each pixel.
const RENDER_ORDER_TABLE_DEPTH = 2.5;
const RENDER_ORDER_GRID = 3;
const RENDER_ORDER_AXES = 4;

/**
 * Draws a radial gradient into a square texture.
 *
 * @param innerColor - CSS color at the center, up to `innerStop`.
 * @param outerColor - CSS color at the edge of the inscribed circle and beyond.
 * @param innerStop - Fraction of the radius, 0 to 1, where the blend starts.
 * @returns The texture; the caller sets its color space and disposes of it.
 * @throws Error when the browser provides no 2D canvas context.
 */
function createRadialGradientTexture(
  innerColor: string,
  outerColor: string,
  innerStop: number,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = GRADIENT_TEXTURE_SIZE;
  canvas.height = GRADIENT_TEXTURE_SIZE;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error(
      'Cannot draw the viewport gradients: the browser provides no 2D canvas context.',
    );
  }
  const half = GRADIENT_TEXTURE_SIZE / 2;
  const gradient = context.createRadialGradient(half, half, 0, half, half, half);
  gradient.addColorStop(innerStop, innerColor);
  gradient.addColorStop(1, outerColor);
  context.fillStyle = gradient;
  context.fillRect(0, 0, GRADIENT_TEXTURE_SIZE, GRADIENT_TEXTURE_SIZE);
  return new CanvasTexture(canvas);
}

/**
 * Creates a flat horizontal layer lying on the table plane.
 *
 * @param width - Size along x, in voxels.
 * @param depth - Size along z, in voxels.
 * @param centerX - Center of the layer on x.
 * @param centerZ - Center of the layer on z.
 * @param material - Material of the layer.
 * @param renderOrder - Position in the back-to-front order of the flat layers.
 * @returns The mesh, facing up at height 0.
 */
function createFlatLayer(
  width: number,
  depth: number,
  centerX: number,
  centerZ: number,
  material: Material,
  renderOrder: number,
): Mesh {
  const mesh = new Mesh(new PlaneGeometry(width, depth), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centerX, 0, centerZ);
  mesh.renderOrder = renderOrder;
  return mesh;
}

/**
 * Creates a set of line segments drawn over the table.
 *
 * @param points - Segment end points, 6 numbers per segment (two xyz positions).
 * @param color - Line color.
 * @param opacity - Line opacity, 0 to 1.
 * @param renderOrder - Position in the back-to-front order of the flat layers.
 * @param vertexColors - Per-vertex RGB colors replacing `color`, 3 numbers per end point.
 * @returns The line object.
 */
function createLines(
  points: readonly number[],
  color: string,
  opacity: number,
  renderOrder: number,
  vertexColors?: readonly number[],
): LineSegments {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  if (vertexColors !== undefined) {
    geometry.setAttribute('color', new Float32BufferAttribute(vertexColors, 3));
  }
  const material = new LineBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    vertexColors: vertexColors !== undefined,
  });
  const lines = new LineSegments(geometry, material);
  lines.renderOrder = renderOrder;
  return lines;
}

/**
 * Lists the grid lines of the footprint, split into thin and major lines.
 *
 * @param size - Scene size in voxels; the grid covers `size.x` by `size.z` cells.
 * @returns Segment end points of the thin lines and of the major lines (one every
 *   `GRID_MAJOR_INTERVAL` cells, counted from the origin).
 */
function gridLinePoints(size: Vec3): { minor: number[]; major: number[] } {
  const minor: number[] = [];
  const major: number[] = [];
  for (let x = 0; x <= size.x; x += 1) {
    (x % GRID_MAJOR_INTERVAL === 0 ? major : minor).push(x, 0, 0, x, 0, size.z);
  }
  for (let z = 0; z <= size.z; z += 1) {
    (z % GRID_MAJOR_INTERVAL === 0 ? major : minor).push(0, 0, z, size.x, 0, z);
  }
  return { minor, major };
}

/**
 * Builds the stage for a scene of the given size.
 *
 * The table is much wider than the grid and fades to transparent toward its edge, so it
 * melts into the backdrop without a visible horizon. The footprint of the grid is a
 * slightly darker band carrying the grid lines; the three axis lines start at the grid
 * origin and run along the scene size. Lighting is a warm key light from the upper front
 * left and a hemisphere fill. The stage starts in the editing look, without cast
 * shadows; see `Stage.setMaquetteRendering`.
 *
 * The key light stands where its shadow camera, fitted to the grid, needs it. Only its
 * direction matters to the lighting, so both render modes are lit alike.
 *
 * @param size - Scene size in voxels; y is the height.
 * @param colors - Scene colors read from the design tokens.
 * @returns The stage. Its objects are positioned in scene coordinates (grid origin at 0).
 * @throws Error when the browser provides no 2D canvas context.
 */
export function createStage(size: Vec3, colors: SceneColors): Stage {
  const group = new Group();
  const centerX = size.x / 2;
  const centerZ = size.z / 2;

  const backdrop = createRadialGradientTexture(
    colors.backdropCenter,
    colors.backdropEdge,
    0,
  );
  backdrop.colorSpace = SRGBColorSpace;

  const tableFade = createRadialGradientTexture('#ffffff', '#000000', TABLE_FADE_START);
  const tableSide = Math.max(size.x, size.z) * TABLE_SIZE_FACTOR;
  const table = createFlatLayer(
    tableSide,
    tableSide,
    centerX,
    centerZ,
    new MeshStandardMaterial({
      color: colors.table,
      roughness: TABLE_ROUGHNESS,
      metalness: 0,
      alphaMap: tableFade,
      transparent: true,
      depthWrite: false,
    }),
    RENDER_ORDER_TABLE,
  );

  const footprint = createFlatLayer(
    size.x,
    size.z,
    centerX,
    centerZ,
    new MeshStandardMaterial({
      color: colors.tableFootprint,
      roughness: TABLE_ROUGHNESS,
      metalness: 0,
      transparent: true,
      depthWrite: false,
    }),
    RENDER_ORDER_FOOTPRINT,
  );
  table.receiveShadow = true;
  footprint.receiveShadow = true;

  // Same plane as the table, depth only: it lets the ambient occlusion of the preview
  // see the table. Transparent, so that it is sorted with the flat layers, after the
  // footprint, instead of being drawn before them with the opaque voxels.
  const tableDepth = createFlatLayer(
    tableSide,
    tableSide,
    centerX,
    centerZ,
    new MeshBasicMaterial({ colorWrite: false, transparent: true }),
    RENDER_ORDER_TABLE_DEPTH,
  );
  tableDepth.visible = false;

  const gridPoints = gridLinePoints(size);
  const minorGrid = createLines(
    gridPoints.minor,
    colors.gridMinor,
    GRID_MINOR_OPACITY,
    RENDER_ORDER_GRID,
  );
  const majorGrid = createLines(
    gridPoints.major,
    colors.gridMajor,
    GRID_MAJOR_OPACITY,
    RENDER_ORDER_GRID,
  );

  const axisColors = [colors.axisX, colors.axisY, colors.axisZ].flatMap((hex) => {
    const { r, g, b } = new Color(hex);
    return [r, g, b, r, g, b];
  });
  const axes = createLines(
    [0, 0, 0, size.x, 0, 0, 0, 0, 0, 0, size.y, 0, 0, 0, 0, 0, 0, size.z],
    '#ffffff',
    AXIS_OPACITY,
    RENDER_ORDER_AXES,
    axisColors,
  );

  const fillLight = new HemisphereLight(
    colors.lightSky,
    colors.lightGround,
    FILL_LIGHT_INTENSITY,
  );
  const keyLight = new DirectionalLight(colors.lightKey, KEY_LIGHT_INTENSITY);
  const azimuth = MathUtils.degToRad(KEY_LIGHT_AZIMUTH_DEGREES);
  const elevation = MathUtils.degToRad(KEY_LIGHT_ELEVATION_DEGREES);
  const towardLight = {
    x: -Math.sin(azimuth) * Math.cos(elevation),
    y: Math.sin(elevation),
    z: Math.cos(azimuth) * Math.cos(elevation),
  };
  // A directional light shines from its position toward its target: only that direction
  // matters to the lighting, so the light is placed where its shadow camera must stand.
  const frustum = fitShadowFrustum(size, towardLight, SHADOW_FRUSTUM_MARGIN);
  keyLight.position.set(frustum.position.x, frustum.position.y, frustum.position.z);
  keyLight.target.position.set(frustum.target.x, frustum.target.y, frustum.target.z);
  const { shadow } = keyLight;
  shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  shadow.radius = SHADOW_RADIUS;
  shadow.bias = SHADOW_BIAS;
  shadow.intensity = SHADOW_INTENSITY;
  shadow.camera.left = -frustum.halfWidth;
  shadow.camera.right = frustum.halfWidth;
  shadow.camera.top = frustum.halfHeight;
  shadow.camera.bottom = -frustum.halfHeight;
  shadow.camera.near = 0;
  shadow.camera.far = frustum.far;
  shadow.camera.updateProjectionMatrix();

  const guides = [minorGrid, majorGrid, axes];
  for (const guide of guides) setLayer(guide, GUIDE_LAYER);
  // The lights shine on every layer: a pass that draws the overlays alone then sees the
  // same lights as the others. With lights that come and go from one pass to the next,
  // the renderer would prepare the lit materials again at each frame.
  fillLight.layers.enableAll();
  keyLight.layers.enableAll();

  const drawables = [table, footprint, tableDepth, ...guides];
  // The target of a light only moves it once it is part of the scene.
  group.add(...drawables, fillLight, keyLight, keyLight.target);

  return {
    group,
    backdrop,
    setMaquetteRendering(enabled) {
      keyLight.castShadow = enabled;
      tableDepth.visible = enabled;
    },
    dispose() {
      for (const drawable of drawables) {
        drawable.geometry.dispose();
        // Each stage object is created above with a single material.
        if (!Array.isArray(drawable.material)) drawable.material.dispose();
      }
      tableFade.dispose();
      backdrop.dispose();
      // Releases the shadow map of the light.
      keyLight.dispose();
    },
  };
}
