/**
 * Chunk mesher of the editing view: turns one 32³ chunk of the voxel grid into the
 * vertex data of a mesh, leaving out the faces that can never be seen.
 * Exposes `meshChunk` and the `ChunkMeshData` it returns. Pure computation on the scene
 * model: no Three.js object and no WebGL, so it runs in unit tests. Merging faces into
 * larger rectangles (greedy meshing) is reserved for the export and is not done here.
 */
import {
  CHUNK_SIZE,
  MAX_COLOR_INDEX,
  MAX_STEP,
  SRGB_TO_LINEAR,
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

/** Number of face orientations of a voxel. */
const DIRECTION_COUNT = FACE_DIRECTIONS.length;

/** Number of corners of a face. */
const CORNER_COUNT = FACE_CORNERS.length;

/**
 * Edge length of the padded copy of a chunk: the chunk plus one layer of cells on every
 * side, so that the neighbors of a border cell are read like any other.
 */
const PADDED_SIZE = CHUNK_SIZE + 2;

/** Index offset between two cells of the padded copy adjacent along y. */
const PADDED_ROW = PADDED_SIZE;

/** Index offset between two cells of the padded copy adjacent along z. */
const PADDED_SLICE = PADDED_SIZE * PADDED_SIZE;

/** Index offset in the padded copy of a displacement given in cells on each axis. */
function paddedOffset(dx: number, dy: number, dz: number): number {
  return dx + dy * PADDED_ROW + dz * PADDED_SLICE;
}

/** For each face direction, index offset from a cell to the cell in front of its face. */
const FRONT_OFFSETS = Int32Array.from(FACE_DIRECTIONS, ({ normal }) =>
  paddedOffset(...normal),
);

/** Outward normal of each face direction, 3 numbers per direction. */
const NORMALS = Float32Array.from(FACE_DIRECTIONS.flatMap(({ normal }) => normal));

/**
 * For each face direction and each corner, position of the corner relative to the
 * minimum corner of the voxel: 3 numbers per corner.
 */
const CORNER_POSITIONS = new Float32Array(DIRECTION_COUNT * CORNER_COUNT * 3);

/**
 * For each face direction and each corner, index offsets from a cell to the three cells
 * that can shade that corner, in the layer in front of the face: the one beside the
 * corner along the first tangent, the one along the second tangent, then the diagonal
 * one. 3 numbers per corner.
 */
const OCCLUDER_OFFSETS = new Int32Array(DIRECTION_COUNT * CORNER_COUNT * 3);

FACE_DIRECTIONS.forEach(({ normal, u, v }, direction) => {
  FACE_CORNERS.forEach(([a, b], corner) => {
    const entry = (direction * CORNER_COUNT + corner) * 3;
    for (let axis = 0; axis < 3; axis += 1) {
      CORNER_POSITIONS[entry + axis] =
        Math.max(normal[axis] ?? 0, 0) + a * (u[axis] ?? 0) + b * (v[axis] ?? 0);
    }
    // Direction from the face center toward this corner along each tangent.
    const side1 = (a === 1 ? 1 : -1) * paddedOffset(...u);
    const side2 = (b === 1 ? 1 : -1) * paddedOffset(...v);
    const front = paddedOffset(...normal);
    OCCLUDER_OFFSETS[entry] = front + side1;
    OCCLUDER_OFFSETS[entry + 1] = front + side2;
    OCCLUDER_OFFSETS[entry + 2] = front + side1 + side2;
  });
});

// Work buffers reused by every call: meshing runs on each edit, and allocating them each
// time would cost more than filling them. `meshChunk` is synchronous and never re-entered.

/** Build step of each cell of the padded copy of the chunk being meshed, 0 = empty. */
const paddedSteps = new Uint16Array(PADDED_SIZE * PADDED_SIZE * PADDED_SIZE);

/** For each cell of the chunk being meshed, one bit per face direction that is shown. */
const visibleFaces = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);

/** Number of values per palette entry in `linearColors`. */
const COLOR_CHANNELS = 3;

/** Linear RGB of the palette colors met while meshing, by color index. */
const linearColors = new Float32Array((MAX_COLOR_INDEX + 1) * COLOR_CHANNELS);

/** Whether `linearColors` holds the color of an index for the chunk being meshed. */
const linearColorKnown = new Uint8Array(MAX_COLOR_INDEX + 1);

/**
 * Copies the build steps of a chunk and of the layer of cells around it into
 * `paddedSteps`. A filled cell always has a step of 1 or more, so the steps alone tell
 * which cells are filled.
 *
 * @param grid - Grid the chunk belongs to; the surrounding layer is read through it, so
 *   cells of adjacent chunks are seen and cells outside the grid are empty.
 * @param chunk - Storage of the chunk being meshed.
 * @param coord - Position of that chunk in the chunk lattice.
 */
function fillPaddedSteps(grid: VoxelGrid, chunk: Chunk, coord: ChunkCoord): void {
  // Scene position of the padded cell (0, 0, 0): one cell before the chunk.
  const originX = coord.cx * CHUNK_SIZE - 1;
  const originY = coord.cy * CHUNK_SIZE - 1;
  const originZ = coord.cz * CHUNK_SIZE - 1;
  const last = PADDED_SIZE - 1;
  for (let pz = 0; pz < PADDED_SIZE; pz += 1) {
    for (let py = 0; py < PADDED_SIZE; py += 1) {
      const row = paddedOffset(0, py, pz);
      if (pz === 0 || pz === last || py === 0 || py === last) {
        for (let px = 0; px < PADDED_SIZE; px += 1) {
          paddedSteps[row + px] = grid.getStep(originX + px, originY + py, originZ + pz);
        }
        continue;
      }
      // Inside the chunk on y and z: only the two ends of the row lie outside it.
      paddedSteps[row] = grid.getStep(originX, originY + py, originZ + pz);
      const chunkRow = chunkLocalIndex(0, py - 1, pz - 1);
      paddedSteps.set(chunk.steps.subarray(chunkRow, chunkRow + CHUNK_SIZE), row + 1);
      paddedSteps[row + last] = grid.getStep(originX + last, originY + py, originZ + pz);
    }
  }
}

/**
 * Finds the faces shown by the chunk held in `paddedSteps` and records them in
 * `visibleFaces`.
 *
 * @returns The number of faces shown.
 */
function markVisibleFaces(): number {
  let faceCount = 0;
  for (let lz = 0; lz < CHUNK_SIZE; lz += 1) {
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      const row = paddedOffset(1, ly + 1, lz + 1);
      const chunkRow = chunkLocalIndex(0, ly, lz);
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const step = paddedSteps[row + lx] ?? 0;
        let faces = 0;
        if (step > 0) {
          for (let direction = 0; direction < DIRECTION_COUNT; direction += 1) {
            const front = paddedSteps[row + lx + (FRONT_OFFSETS[direction] ?? 0)] ?? 0;
            // Hidden only by a neighbor that is shown whenever this voxel is.
            if (front > 0 && front <= step) continue;
            faces |= 1 << direction;
            faceCount += 1;
          }
        }
        visibleFaces[chunkRow + lx] = faces;
      }
    }
  }
  return faceCount;
}

/**
 * Makes sure `linearColors` holds a palette color, converting it on first use.
 *
 * @param palette - Colors of the scene.
 * @param colorIndex - Color index to prepare, 1 to 255.
 * @returns The offset of the red channel of that color in `linearColors`.
 */
function linearColorOffset(palette: Palette, colorIndex: number): number {
  const offset = colorIndex * COLOR_CHANNELS;
  if (linearColorKnown[colorIndex] === 1) return offset;
  const color = palette.getColor(colorIndex);
  linearColors[offset] = SRGB_TO_LINEAR[color.r] ?? 0;
  linearColors[offset + 1] = SRGB_TO_LINEAR[color.g] ?? 0;
  linearColors[offset + 2] = SRGB_TO_LINEAR[color.b] ?? 0;
  linearColorKnown[colorIndex] = 1;
  return offset;
}

/** Mesh of a chunk that shows no face. */
function emptyMesh(): ChunkMeshData {
  return {
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    colors: new Float32Array(0),
    steps: new Float32Array(0),
    occluderSteps: new Float32Array(0),
    indices: new Uint32Array(0),
    faceCount: 0,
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
 * Meshing runs on every edit of a chunk, so it is written for speed: the chunk and the
 * cells around it are first copied into a padded array where every neighbor is one index
 * offset away, the faces are counted, and the vertex arrays are then filled at their
 * final size.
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
  const chunk = grid.getChunk(coord.cx, coord.cy, coord.cz);
  if (chunk === undefined) return emptyMesh();

  fillPaddedSteps(grid, chunk, coord);
  const faceCount = markVisibleFaces();
  if (faceCount === 0) return emptyMesh();

  const vertexCount = faceCount * CORNER_COUNT;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const steps = new Float32Array(vertexCount);
  const occluderSteps = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(faceCount * 6);
  // The palette may have changed since the previous call.
  linearColorKnown.fill(0);

  const originX = coord.cx * CHUNK_SIZE;
  const originY = coord.cy * CHUNK_SIZE;
  const originZ = coord.cz * CHUNK_SIZE;
  const occlusion: [number, number, number, number] = [0, 0, 0, 0];
  let vertex = 0;
  let index = 0;

  for (let lz = 0; lz < CHUNK_SIZE; lz += 1) {
    for (let ly = 0; ly < CHUNK_SIZE; ly += 1) {
      for (let lx = 0; lx < CHUNK_SIZE; lx += 1) {
        const local = chunkLocalIndex(lx, ly, lz);
        const faces = visibleFaces[local] ?? 0;
        if (faces === 0) continue;

        const cell = paddedOffset(lx + 1, ly + 1, lz + 1);
        const step = chunk.steps[local] ?? 0;
        const color = linearColorOffset(palette, chunk.colors[local] ?? 0);
        const red = linearColors[color] ?? 0;
        const green = linearColors[color + 1] ?? 0;
        const blue = linearColors[color + 2] ?? 0;
        const x = originX + lx;
        const y = originY + ly;
        const z = originZ + lz;

        for (let direction = 0; direction < DIRECTION_COUNT; direction += 1) {
          if ((faces & (1 << direction)) === 0) continue;
          const nx = NORMALS[direction * 3] ?? 0;
          const ny = NORMALS[direction * 3 + 1] ?? 0;
          const nz = NORMALS[direction * 3 + 2] ?? 0;
          const firstVertex = vertex;

          for (let corner = 0; corner < CORNER_COUNT; corner += 1) {
            const entry = (direction * CORNER_COUNT + corner) * 3;
            const target = vertex * 3;
            positions[target] = x + (CORNER_POSITIONS[entry] ?? 0);
            positions[target + 1] = y + (CORNER_POSITIONS[entry + 1] ?? 0);
            positions[target + 2] = z + (CORNER_POSITIONS[entry + 2] ?? 0);
            normals[target] = nx;
            normals[target + 1] = ny;
            normals[target + 2] = nz;
            colors[target] = red;
            colors[target + 1] = green;
            colors[target + 2] = blue;
            steps[vertex] = step;

            const side1 = paddedSteps[cell + (OCCLUDER_OFFSETS[entry] ?? 0)] ?? 0;
            const side2 = paddedSteps[cell + (OCCLUDER_OFFSETS[entry + 1] ?? 0)] ?? 0;
            const diagonal = paddedSteps[cell + (OCCLUDER_OFFSETS[entry + 2] ?? 0)] ?? 0;
            // A filled cell always has a step of 1 or more; 0 means empty.
            occlusion[corner] = occlusionLevel(side1 > 0, side2 > 0, diagonal > 0);
            occluderSteps[target] = side1 > 0 ? side1 : NO_OCCLUDER_STEP;
            occluderSteps[target + 1] = side2 > 0 ? side2 : NO_OCCLUDER_STEP;
            occluderSteps[target + 2] = diagonal > 0 ? diagonal : NO_OCCLUDER_STEP;
            vertex += 1;
          }

          // The quad is split along the diagonal that joins its two brightest corners,
          // otherwise a single dark corner would bleed across the whole face.
          if (occlusion[0] + occlusion[2] < occlusion[1] + occlusion[3]) {
            indices[index] = firstVertex + 1;
            indices[index + 1] = firstVertex + 2;
            indices[index + 2] = firstVertex + 3;
            indices[index + 3] = firstVertex + 1;
            indices[index + 4] = firstVertex + 3;
            indices[index + 5] = firstVertex;
          } else {
            indices[index] = firstVertex;
            indices[index + 1] = firstVertex + 1;
            indices[index + 2] = firstVertex + 2;
            indices[index + 3] = firstVertex;
            indices[index + 4] = firstVertex + 2;
            indices[index + 5] = firstVertex + 3;
          }
          index += 6;
        }
      }
    }
  }

  return { positions, normals, colors, steps, occluderSteps, indices, faceCount };
}
