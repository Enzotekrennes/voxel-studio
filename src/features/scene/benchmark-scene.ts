/**
 * Reference scene of the performance measurements: a deterministic tabletop model of
 * exactly 200 000 voxels (layered terrain, a paved plaza, buildings, trees and a tower)
 * spread over 20 build steps on a 128 × 64 × 128 grid.
 * Exposes `createBenchmarkScene` and the constants that describe the scene. It is used by
 * the performance run (`e2e/perf.spec.ts`) and by tests only: nothing in the application
 * imports it, so it is left out of the production bundle.
 */
import { EMPTY_COLOR, type Vec3, type VoxelGrid } from './grid';
import { createScene, setSceneSteps, type Scene } from './scene';

/** Number of voxels of the benchmark scene: the size the editor must stay fluid at. */
export const BENCHMARK_VOXEL_COUNT = 200_000;

/** Number of build steps of the benchmark scene, each holding at least one voxel. */
export const BENCHMARK_STEP_COUNT = 20;

/** Size of the grid of the benchmark scene, in voxels. */
export const BENCHMARK_SCENE_SIZE: Vec3 = Object.freeze({ x: 128, y: 64, z: 128 });

/**
 * Empty block of 64 × 16 × 64 cells standing on the plaza, kept free for the box
 * measurement. Its only filled cells are the 15 voxels of the lamp post, in the column of
 * its `max` corner, whose top face lets a box drag reach the full height of the block.
 */
export const BENCHMARK_CLEARING: { readonly min: Vec3; readonly max: Vec3 } =
  Object.freeze({
    min: Object.freeze({ x: 60, y: 8, z: 60 }),
    max: Object.freeze({ x: 123, y: 23, z: 123 }),
  });

/**
 * Color index of the bottom terrain band (the four lowest layers of the whole grid): one
 * connected region of 65 536 voxels, used by the fill measurement.
 */
export const BENCHMARK_BEDROCK_COLOR = 10;

/** Height of one terrain band, in voxels: each band is one build step and one color. */
const TERRAIN_BAND_HEIGHT = 4;

/** Color index of each terrain band, from the bottom: rock, then earth, then grass shades. */
const TERRAIN_BAND_COLORS: readonly number[] = [BENCHMARK_BEDROCK_COLOR, 44, 41, 99, 96];

/** Lowest and highest number of filled layers of a terrain column. */
const TERRAIN_MIN_HEIGHT = 2;
const TERRAIN_MAX_HEIGHT = TERRAIN_BAND_HEIGHT * TERRAIN_BAND_COLORS.length;

/** Build step and color of the paving, the top layer of the plaza. */
const PAVING_STEP = 6;
const PAVING_COLOR = 4;

/** Build step and color of the lamp post standing in a corner of the plaza. */
const LAMP_STEP = 7;
const LAMP_COLOR = 13;

/** A solid building: a block standing on the terrain, one build step each. */
interface Building {
  /** Lowest x and z of the footprint. */
  readonly x: number;
  readonly z: number;
  /** Footprint side along x and along z, in voxels. */
  readonly width: number;
  readonly depth: number;
  /** Height of the top of the roof above the grid floor, in voxels. */
  readonly top: number;
  /** Color index of the walls; the roof layer takes `roofColor`. */
  readonly wallColor: number;
  readonly roofColor: number;
}

/** First build step of the buildings; building n takes step `FIRST_BUILDING_STEP + n`. */
const FIRST_BUILDING_STEP = 8;

/** The nine buildings, all outside the plaza. */
const BUILDINGS: readonly Building[] = [
  { x: 6, z: 6, width: 14, depth: 14, top: 34, wallColor: 20, roofColor: 25 },
  { x: 28, z: 8, width: 12, depth: 18, top: 28, wallColor: 35, roofColor: 40 },
  { x: 50, z: 4, width: 16, depth: 12, top: 40, wallColor: 153, roofColor: 158 },
  { x: 76, z: 10, width: 14, depth: 14, top: 30, wallColor: 170, roofColor: 175 },
  { x: 100, z: 6, width: 18, depth: 16, top: 36, wallColor: 200, roofColor: 205 },
  { x: 6, z: 30, width: 16, depth: 14, top: 32, wallColor: 230, roofColor: 235 },
  { x: 10, z: 54, width: 14, depth: 16, top: 26, wallColor: 65, roofColor: 70 },
  { x: 8, z: 80, width: 18, depth: 14, top: 38, wallColor: 125, roofColor: 130 },
  { x: 12, z: 104, width: 14, depth: 16, top: 30, wallColor: 245, roofColor: 250 },
];

/** Build steps of the three groves of trees. */
const GROVE_STEPS: readonly number[] = [17, 18, 19];

/** Number of trees planted per grove. */
const TREES_PER_GROVE = 20;

/** Colors of a tree: trunk, then the leaf shades a crown alternates between. */
const TRUNK_COLOR = 39;
const LEAF_COLORS: readonly number[] = [112, 115, 100];

/** Height of a trunk and radius of a crown, in voxels. */
const TRUNK_HEIGHT = 4;
const CROWN_RADIUS = 2;

/** Build step, footprint and color of the tower that brings the scene to its exact size. */
const TOWER_STEP = BENCHMARK_STEP_COUNT;
const TOWER_ORIGIN = { x: 36, z: 36 };
const TOWER_SIDE = 12;
const TOWER_COLOR = 7;

/**
 * Creates a small deterministic pseudo-random generator (mulberry32). `Math.random`
 * cannot be seeded, and the scene must be the same on every run for measurements to be
 * comparable.
 *
 * @param seed - Any 32-bit integer; the same seed gives the same sequence.
 * @returns A function returning the next number of the sequence, from 0 included to 1
 *   excluded.
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Tells whether a column of the grid belongs to the flat plaza. */
function isPlaza(x: number, z: number): boolean {
  const { min, max } = BENCHMARK_CLEARING;
  return x >= min.x && x <= max.x && z >= min.z && z <= max.z;
}

/**
 * Number of filled terrain layers of a column: rolling hills made of three sine waves,
 * flattened to the plaza height under the clearing.
 */
function terrainHeight(x: number, z: number): number {
  if (isPlaza(x, z)) return BENCHMARK_CLEARING.min.y;
  const height = Math.round(
    8.5 + 5 * Math.sin(x / 17) + 4 * Math.cos(z / 23) + 2 * Math.sin((x + z) / 9),
  );
  return Math.min(Math.max(height, TERRAIN_MIN_HEIGHT), TERRAIN_MAX_HEIGHT);
}

/** Fills a cell when it is inside the grid and still empty; filled cells are kept. */
function fillIfEmpty(
  grid: VoxelGrid,
  x: number,
  y: number,
  z: number,
  color: number,
  step: number,
): void {
  if (!grid.contains(x, y, z) || grid.getColor(x, y, z) !== EMPTY_COLOR) return;
  grid.setVoxel(x, y, z, color, step);
}

/** Lays the terrain in bands of four layers (steps 1 to 5), then the paving of the plaza. */
function buildTerrain(grid: VoxelGrid): void {
  for (let z = 0; z < grid.size.z; z += 1) {
    for (let x = 0; x < grid.size.x; x += 1) {
      const height = terrainHeight(x, z);
      for (let y = 0; y < height; y += 1) {
        const band = Math.floor(y / TERRAIN_BAND_HEIGHT);
        const paved = isPlaza(x, z) && y === height - 1;
        grid.setVoxel(
          x,
          y,
          z,
          paved ? PAVING_COLOR : (TERRAIN_BAND_COLORS[band] ?? BENCHMARK_BEDROCK_COLOR),
          paved ? PAVING_STEP : band + 1,
        );
      }
    }
  }
}

/** Raises the lamp post in the `max` corner of the clearing, one voxel short of its top. */
function buildLamp(grid: VoxelGrid): void {
  const { min, max } = BENCHMARK_CLEARING;
  for (let y = min.y; y < max.y; y += 1) {
    grid.setVoxel(max.x, y, max.z, LAMP_COLOR, LAMP_STEP);
  }
}

/** Raises one solid building from the terrain up to its roof layer. */
function buildBuilding(grid: VoxelGrid, building: Building, step: number): void {
  for (let z = building.z; z < building.z + building.depth; z += 1) {
    for (let x = building.x; x < building.x + building.width; x += 1) {
      for (let y = 0; y < building.top; y += 1) {
        const color = y === building.top - 1 ? building.roofColor : building.wallColor;
        fillIfEmpty(grid, x, y, z, color, step);
      }
    }
  }
}

/**
 * Plants one tree on top of whatever stands in a column: a trunk, then a rounded crown.
 * Nothing is planted on the plaza, which must stay clear.
 */
function plantTree(grid: VoxelGrid, x: number, z: number, step: number): void {
  if (isPlaza(x, z)) return;
  let base = 0;
  while (base < grid.size.y && grid.getColor(x, base, z) !== EMPTY_COLOR) base += 1;
  for (let y = base; y < base + TRUNK_HEIGHT; y += 1) {
    fillIfEmpty(grid, x, y, z, TRUNK_COLOR, step);
  }
  const crownY = base + TRUNK_HEIGHT + 1;
  for (let dz = -CROWN_RADIUS; dz <= CROWN_RADIUS; dz += 1) {
    for (let dy = -CROWN_RADIUS; dy <= CROWN_RADIUS; dy += 1) {
      for (let dx = -CROWN_RADIUS; dx <= CROWN_RADIUS; dx += 1) {
        // Corners are cut off so that the crown reads as a ball, not as a cube.
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > CROWN_RADIUS + 1) continue;
        if (isPlaza(x + dx, z + dz)) continue;
        const color = LEAF_COLORS[(x + z + dy + CROWN_RADIUS) % LEAF_COLORS.length];
        fillIfEmpty(grid, x + dx, crownY + dy, z + dz, color ?? TRUNK_COLOR, step);
      }
    }
  }
}

/**
 * Raises the tower voxel by voxel, layer after layer, until the grid holds exactly
 * `BENCHMARK_VOXEL_COUNT` voxels.
 *
 * @throws Error when the tower reaches the top of the grid before the count is met, or
 *   when the scene already holds too many voxels: the constants of this file no longer
 *   add up and must be adjusted.
 */
function buildTower(grid: VoxelGrid): void {
  for (let y = 0; y < grid.size.y; y += 1) {
    for (let z = TOWER_ORIGIN.z; z < TOWER_ORIGIN.z + TOWER_SIDE; z += 1) {
      for (let x = TOWER_ORIGIN.x; x < TOWER_ORIGIN.x + TOWER_SIDE; x += 1) {
        if (grid.voxelCount === BENCHMARK_VOXEL_COUNT) return;
        fillIfEmpty(grid, x, y, z, TOWER_COLOR, TOWER_STEP);
      }
    }
  }
  if (grid.voxelCount !== BENCHMARK_VOXEL_COUNT) {
    throw new Error(
      `The benchmark scene holds ${String(grid.voxelCount)} voxels instead of ${String(BENCHMARK_VOXEL_COUNT)}: adjust the terrain, buildings or tower constants of benchmark-scene.ts.`,
    );
  }
}

/**
 * Creates the benchmark scene: the same 200 000 voxels, colors and steps on every call.
 *
 * Steps 1 to 5 are the terrain bands, 6 the paving of the plaza, 7 the lamp post, 8 to 16
 * the buildings, 17 to 19 the groves, 20 the tower. Solid volumes are filled, as a model
 * built with the box tool would be, so most voxels are hidden inside.
 *
 * @returns The scene, named "Scène de mesure", positioned on its last step.
 * @throws Error when the constants of this file no longer give exactly
 *   `BENCHMARK_VOXEL_COUNT` voxels.
 */
export function createBenchmarkScene(): Scene {
  const scene = createScene(BENCHMARK_SCENE_SIZE, 'Scène de mesure');
  const { grid } = scene;

  buildTerrain(grid);
  buildLamp(grid);
  BUILDINGS.forEach((building, index) => {
    buildBuilding(grid, building, FIRST_BUILDING_STEP + index);
  });
  const random = createRandom(BENCHMARK_VOXEL_COUNT);
  for (const step of GROVE_STEPS) {
    for (let tree = 0; tree < TREES_PER_GROVE; tree += 1) {
      const x = Math.floor(random() * grid.size.x);
      const z = Math.floor(random() * grid.size.z);
      plantTree(grid, x, z, step);
    }
  }
  if (grid.voxelCount >= BENCHMARK_VOXEL_COUNT) {
    throw new Error(
      `The benchmark scene holds ${String(grid.voxelCount)} voxels before its tower, ${String(BENCHMARK_VOXEL_COUNT)} or more: lower the terrain or the buildings in benchmark-scene.ts.`,
    );
  }
  buildTower(grid);

  setSceneSteps(scene, BENCHMARK_STEP_COUNT, BENCHMARK_STEP_COUNT);
  return scene;
}
