/**
 * Chunk mesher of the editing view: turns one 32³ chunk of the voxel grid into the
 * vertex data of a mesh, leaving out the faces that can never be seen.
 * Exposes `meshChunk` and the `ChunkMeshData` it returns. Pure computation on the scene
 * model: no Three.js object and no WebGL, so it runs in unit tests. Merging faces into
 * larger rectangles (greedy meshing) is reserved for the export and is not done here.
 */
import {
  CHUNK_SIZE,
  EMPTY_COLOR,
  MAX_STEP,
  chunkLocalIndex,
  type Chunk,
  type ChunkCoord,
  type Palette,
  type VoxelGrid,
} from '../scene';

/**
 * Value stored in `ChunkMeshData.occluderSteps` for a cell that holds no voxel: above
 * every build step, so no step threshold ever counts the cell as an occluder.
 */
export const NO_OCCLUDER_STEP = MAX_STEP + 1;

/** Vertex data of one chunk, ready to be copied into GPU buffers. */
export interface ChunkMeshData {
  /** Vertex positions in scene units (1 unit = 1 voxel), 3 numbers per vertex. */
  readonly positions: Float32Array;
  /** Unit face normals, 3 numbers per vertex. */
  readonly normals: Float32Array;
  /**
   * Linear RGB colors from 0 to 1, 3 numbers per vertex: the palette color of the voxel,
   * not darkened. Ambient occlusion is applied by the material from `occluderSteps`.
   */
  readonly colors: Float32Array;
  /** Build step of the voxel each vertex belongs to, 1 number per vertex. */
  readonly steps: Float32Array;
  /**
   * Ambient occlusion data, 3 numbers per vertex: the build step of each of the three
   * cells that can shade the vertex (the two beside its corner, then the diagonal one, in
   * the layer in front of the face), or `NO_OCCLUDER_STEP` for an empty cell. Storing
   * steps rather than a baked darkness lets the material ignore the voxels of steps that
   * are not shown yet during a replay, without meshing again.
   */
  readonly occluderSteps: Float32Array;
  /** Triangle list, 6 indices per face, counter-clockwise seen from outside. */
  readonly indices: Uint32Array;
  /** Number of square faces produced (4 vertices and 2 triangles each). */
  readonly faceCount: number;
}

type Triple = readonly [number, number, number];

/** One of the six face orientations of a voxel. */
interface FaceDirection {
  /** Outward normal of the face. */
  readonly normal: Triple;
  /** First tangent axis; `u` cross `v` equals `normal`, which fixes the winding. */
  readonly u: Triple;
  /** Second tangent axis. */
  readonly v: Triple;
}

const FACE_DIRECTIONS: readonly FaceDirection[] = [
  { normal: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { normal: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { normal: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];

/** Corners of a face as (u, v) offsets, counter-clockwise seen from outside. */
const FACE_CORNERS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const CHANNEL_MAX = 255;

/** Linear value of each 8-bit sRGB channel value; vertex colors are expected linear. */
const SRGB_TO_LINEAR = Float32Array.from({ length: CHANNEL_MAX + 1 }, (_, value) => {
  const encoded = value / CHANNEL_MAX;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
});

/** Reads cells by scene position, straight from the chunk arrays when possible. */
interface CellReader {
  /** Color index at a scene position, 0 when empty or outside the grid. */
  colorAt(x: number, y: number, z: number): number;
  /** Build step at a scene position, 0 when empty or outside the grid. */
  stepAt(x: number, y: number, z: number): number;
}

/**
 * Builds the cell reader of a chunk: positions inside the chunk are read from its arrays
 * without bounds checks, the others (adjacent chunks, outside the grid) through the grid.
 *
 * @param grid - Grid the chunk belongs to.
 * @param chunk - Storage of the chunk being meshed.
 * @param coord - Position of that chunk in the chunk lattice.
 * @returns The reader, addressed in scene coordinates.
 */
function createCellReader(grid: VoxelGrid, chunk: Chunk, coord: ChunkCoord): CellReader {
  const originX = coord.cx * CHUNK_SIZE;
  const originY = coord.cy * CHUNK_SIZE;
  const originZ = coord.cz * CHUNK_SIZE;
  const localIndex = (x: number, y: number, z: number): number => {
    const lx = x - originX;
    const ly = y - originY;
    const lz = z - originZ;
    const inside =
      lx >= 0 &&
      ly >= 0 &&
      lz >= 0 &&
      lx < CHUNK_SIZE &&
      ly < CHUNK_SIZE &&
      lz < CHUNK_SIZE;
    return inside ? chunkLocalIndex(lx, ly, lz) : -1;
  };
  return {
    colorAt(x, y, z) {
      const local = localIndex(x, y, z);
      if (local < 0) return grid.getColor(x, y, z);
      return chunk.colors[local] ?? EMPTY_COLOR;
    },
    stepAt(x, y, z) {
      const local = localIndex(x, y, z);
      if (local < 0) return grid.getStep(x, y, z);
      return chunk.steps[local] ?? 0;
    },
  };
}

/**
 * Computes the occlusion level of a face corner from the three cells that touch it in
 * the layer in front of the face.
 *
 * @param side1 - Whether the cell next to the corner along the first tangent is filled.
 * @param side2 - Whether the cell next to the corner along the second tangent is filled.
 * @param corner - Whether the diagonal cell is filled.
 * @returns 0 (most occluded) to 3 (open). Two filled sides hide the diagonal cell, so
 *   they give 0 whatever it holds. The material computes the same level per step
 *   threshold (see `voxel-material.ts`); keep the two in line.
 */
function occlusionLevel(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return 0;
  return 3 - Number(side1) - Number(side2) - Number(corner);
}

/**
 * Meshes one chunk of the grid for the editing view.
 *
 * A face between two filled voxels is left out only when the step of the neighbor is
 * lower than or equal to the step of the voxel: the neighbor is then visible whenever the
 * voxel is, so the face can never show. A neighbor of a later step keeps the face,
 * because replaying the build with a step threshold hides that neighbor and must not
 * leave a hole. Neighbors are also read in the adjacent chunks.
 *
 * Each vertex records the build steps of the filled cells around it, for the ambient
 * occlusion computed by the material (see `ChunkMeshData.occluderSteps`). Those cells can
 * belong to a chunk that only shares an edge or a corner with this one. Each face is
 * split along the diagonal that suits the occlusion of the complete scene, every step
 * included: that choice is baked and does not follow the replay.
 *
 * @param grid - Grid to read; it is not modified and its modified flags are untouched.
 * @param palette - Colors of the scene; the alpha channel is ignored (opaque voxels).
 * @param coord - Chunk to mesh, in chunk lattice coordinates.
 * @returns The vertex data, in scene coordinates. All arrays are empty when the chunk
 *   was never written, lies outside the lattice or shows no face.
 */
export function meshChunk(
  grid: VoxelGrid,
  palette: Palette,
  coord: ChunkCoord,
): ChunkMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const steps: number[] = [];
  const occluderSteps: number[] = [];
  const indices: number[] = [];

  const chunk = grid.getChunk(coord.cx, coord.cy, coord.cz);
  if (chunk !== undefined) {
    const cells = createCellReader(grid, chunk, coord);
    const occlusion: [number, number, number, number] = [0, 0, 0, 0];

    for (let lz = 0; lz < CHUNK_SIZE; lz += 1) {
      for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
        for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
          const local = chunkLocalIndex(lx, ly, lz);
          const colorIndex = chunk.colors[local] ?? EMPTY_COLOR;
          if (colorIndex === EMPTY_COLOR) continue;

          const step = chunk.steps[local] ?? 0;
          const x = coord.cx * CHUNK_SIZE + lx;
          const y = coord.cy * CHUNK_SIZE + ly;
          const z = coord.cz * CHUNK_SIZE + lz;
          const color = palette.getColor(colorIndex);
          const red = SRGB_TO_LINEAR[color.r] ?? 0;
          const green = SRGB_TO_LINEAR[color.g] ?? 0;
          const blue = SRGB_TO_LINEAR[color.b] ?? 0;

          for (const { normal, u, v } of FACE_DIRECTIONS) {
            const [nx, ny, nz] = normal;
            // Cell in front of the face: the neighbor that may hide it.
            const fx = x + nx;
            const fy = y + ny;
            const fz = z + nz;
            if (
              cells.colorAt(fx, fy, fz) !== EMPTY_COLOR &&
              cells.stepAt(fx, fy, fz) <= step
            ) {
              continue;
            }

            const [ux, uy, uz] = u;
            const [vx, vy, vz] = v;
            const firstVertex = positions.length / 3;
            FACE_CORNERS.forEach(([a, b], corner) => {
              positions.push(
                x + Math.max(nx, 0) + a * ux + b * vx,
                y + Math.max(ny, 0) + a * uy + b * vy,
                z + Math.max(nz, 0) + a * uz + b * vz,
              );
              normals.push(nx, ny, nz);
              steps.push(step);

              // Direction from the face center toward this corner along each tangent.
              const du = a === 1 ? 1 : -1;
              const dv = b === 1 ? 1 : -1;
              const side1 = cells.stepAt(fx + du * ux, fy + du * uy, fz + du * uz);
              const side2 = cells.stepAt(fx + dv * vx, fy + dv * vy, fz + dv * vz);
              const diagonal = cells.stepAt(
                fx + du * ux + dv * vx,
                fy + du * uy + dv * vy,
                fz + du * uz + dv * vz,
              );
              // A filled cell always has a step of 1 or more; 0 means empty.
              occlusion[corner] = occlusionLevel(side1 > 0, side2 > 0, diagonal > 0);
              occluderSteps.push(
                side1 > 0 ? side1 : NO_OCCLUDER_STEP,
                side2 > 0 ? side2 : NO_OCCLUDER_STEP,
                diagonal > 0 ? diagonal : NO_OCCLUDER_STEP,
              );
              colors.push(red, green, blue);
            });

            // The quad is split along the diagonal that joins its two brightest corners,
            // otherwise a single dark corner would bleed across the whole face.
            if (occlusion[0] + occlusion[2] < occlusion[1] + occlusion[3]) {
              indices.push(
                firstVertex + 1,
                firstVertex + 2,
                firstVertex + 3,
                firstVertex + 1,
                firstVertex + 3,
                firstVertex,
              );
            } else {
              indices.push(
                firstVertex,
                firstVertex + 1,
                firstVertex + 2,
                firstVertex,
                firstVertex + 2,
                firstVertex + 3,
              );
            }
          }
        }
      }
    }
  }

  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    colors: Float32Array.from(colors),
    steps: Float32Array.from(steps),
    occluderSteps: Float32Array.from(occluderSteps),
    indices: Uint32Array.from(indices),
    faceCount: indices.length / 6,
  };
}
