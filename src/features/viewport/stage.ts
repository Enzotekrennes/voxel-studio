/**
 * Stage of the editing view: everything around the voxels. Builds the radial backdrop,
 * the table top with the grid footprint, the grid lines, the axis lines and the lights.
 * Exposes `createStage` and the `Stage` it returns. Voxel meshes, camera and renderer
 * are handled by `viewport-engine.ts`.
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
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
  type Texture,
} from 'three';

import type { Vec3 } from '../scene';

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
  TABLE_FADE_START,
  TABLE_ROUGHNESS,
  TABLE_SIZE_FACTOR,
} from './render-config';
import type { SceneColors } from './scene-colors';

/** The objects that dress the scene around the voxels. */
export interface Stage {
  /** Table, footprint, grid, axes and lights, to add to the rendered scene. */
  readonly group: Group;
  /** Backdrop texture, to set as the background of the rendered scene. */
  readonly backdrop: Texture;
  /** Releases the GPU resources of the stage (geometries, materials, textures). */
  dispose(): void;
}

// The flat layers all lie on the table plane and do not write depth; this order draws
// them back to front, after the opaque voxels, so they never flicker against each other.
const RENDER_ORDER_TABLE = 1;
const RENDER_ORDER_FOOTPRINT = 2;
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
 * origin and run along the scene size. Lighting is the editing one: a warm key light
 * from the upper front left and a hemisphere fill, without cast shadows.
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
  // A directional light shines from its position toward the origin: only the direction matters.
  keyLight.position.set(
    -Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  );

  const drawables = [table, footprint, minorGrid, majorGrid, axes];
  group.add(...drawables, fillLight, keyLight);

  return {
    group,
    backdrop,
    dispose() {
      for (const drawable of drawables) {
        drawable.geometry.dispose();
        // Each stage object is created above with a single material.
        if (!Array.isArray(drawable.material)) drawable.material.dispose();
      }
      tableFade.dispose();
      backdrop.dispose();
    },
  };
}
