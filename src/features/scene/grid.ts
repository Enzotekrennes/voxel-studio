/**
 * Voxel grid stored in chunks of 32³. Each voxel holds a palette color index (1 byte,
 * 0 = empty) and the build step it belongs to (2 bytes). Chunks are allocated on first
 * write and flagged as modified so that only they are meshed again.
 * Exposes the `VoxelGrid` class, its value types and its limits. It knows nothing about
 * rendering, palette colors or undo; see `palette.ts` and `commands.ts`.
 */
import { SceneError } from './errors';

/** Edge length of a chunk, in voxels. 32³ keeps the meshing of one chunk instantaneous. */
export const CHUNK_SIZE = 32;

/** Smallest scene size allowed on an axis, in voxels. */
export const MIN_SCENE_SIZE = 1;

/** Largest scene size allowed on an axis: the `.vox` format stores coordinates on 1 byte. */
export const MAX_SCENE_SIZE = 256;

/** Color index that marks an empty voxel. */
export const EMPTY_COLOR = 0;

/** Largest color index: the color of a voxel is stored on 1 byte. */
export const MAX_COLOR_INDEX = 255;

/** Step carried by the first voxels of a scene. Steps are numbered from 1. */
export const FIRST_STEP = 1;

/** Largest step: the step of a voxel is stored on 2 bytes. */
export const MAX_STEP = 65535;

// CHUNK_SIZE is a power of two, so chunk and local coordinates come from bit operations.
const CHUNK_SHIFT = 5;
const CHUNK_MASK = CHUNK_SIZE - 1;
const CHUNK_VOLUME = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE;

/** Integer triple along the x, y and z axes: a scene size or a voxel position. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Content of one grid cell. */
export interface Voxel {
  /** Palette color index, 1 to 255, or 0 when the cell is empty. */
  readonly color: number;
  /** Build step, 1 to 65535, or 0 when the cell is empty. */
  readonly step: number;
}

/** A filled cell together with its position, as yielded by the grid iteration. */
export interface FilledVoxel extends Vec3, Voxel {}

/** Content of an empty cell. */
export const EMPTY_VOXEL: Voxel = Object.freeze({ color: EMPTY_COLOR, step: 0 });

/** Position of a chunk in the chunk lattice (voxel position divided by `CHUNK_SIZE`). */
export interface ChunkCoord {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
}

/**
 * Storage of one chunk. Cells are addressed with {@link chunkLocalIndex}.
 * Consumers read the arrays; only the grid writes to them.
 */
export interface Chunk {
  /** Color index of each of the 32³ cells, 0 = empty. */
  readonly colors: Uint8Array;
  /** Build step of each of the 32³ cells, 0 = empty. */
  readonly steps: Uint16Array;
}

interface StoredChunk extends Chunk {
  dirty: boolean;
}

/**
 * Computes the index of a cell inside the arrays of a chunk.
 *
 * @param lx - Local x, 0 to 31.
 * @param ly - Local y, 0 to 31.
 * @param lz - Local z, 0 to 31.
 * @returns The index into `Chunk.colors` and `Chunk.steps`.
 */
export function chunkLocalIndex(lx: number, ly: number, lz: number): number {
  return lx | (ly << CHUNK_SHIFT) | (lz << (2 * CHUNK_SHIFT));
}

/**
 * Checks that a color index and a step form a storable voxel: either the empty voxel
 * (color 0 and step 0) or a color from 1 to 255 with a step from 1 to 65535.
 *
 * @param color - Palette color index to check.
 * @param step - Build step to check.
 * @throws SceneError `INVALID_COLOR_INDEX` or `INVALID_STEP` when a value is not an
 *   integer in its range, or when an empty voxel carries a step.
 */
export function assertValidVoxel(color: number, step: number): void {
  if (!Number.isInteger(color) || color < EMPTY_COLOR || color > MAX_COLOR_INDEX) {
    throw new SceneError(
      'INVALID_COLOR_INDEX',
      `Invalid color index ${String(color)}: expected an integer from ${String(EMPTY_COLOR)} to ${String(MAX_COLOR_INDEX)}.`,
    );
  }
  if (color === EMPTY_COLOR) {
    if (step !== 0) {
      throw new SceneError(
        'INVALID_STEP',
        `Invalid step ${String(step)} for an empty voxel: expected 0.`,
      );
    }
    return;
  }
  if (!Number.isInteger(step) || step < FIRST_STEP || step > MAX_STEP) {
    throw new SceneError(
      'INVALID_STEP',
      `Invalid step ${String(step)}: expected an integer from ${String(FIRST_STEP)} to ${String(MAX_STEP)}.`,
    );
  }
}

/** Throws `INVALID_SIZE` unless every axis is an integer within the scene size limits. */
function assertValidSize(size: Vec3): void {
  for (const axis of ['x', 'y', 'z'] as const) {
    const length = size[axis];
    if (!Number.isInteger(length) || length < MIN_SCENE_SIZE || length > MAX_SCENE_SIZE) {
      throw new SceneError(
        'INVALID_SIZE',
        `Invalid scene size ${String(length)} on axis ${axis}: expected an integer from ${String(MIN_SCENE_SIZE)} to ${String(MAX_SCENE_SIZE)}.`,
      );
    }
  }
}

/**
 * Grid of voxels of a fixed size, stored in chunks allocated on demand.
 * All coordinates are integers; the origin is the corner (0, 0, 0).
 */
export class VoxelGrid {
  /** Size of the scene in voxels on each axis. */
  readonly size: Vec3;

  /** Number of chunks on each axis (scene size divided by `CHUNK_SIZE`, rounded up). */
  readonly chunkCounts: Vec3;

  private readonly chunks: (StoredChunk | undefined)[];
  private filledCount = 0;
  /**
   * Number of voxels of each build step, indexed by step. Kept up to date by `setVoxel`
   * so that counting the voxels of a step never scans the grid.
   */
  private readonly stepCounts = new Uint32Array(MAX_STEP + 1);

  /**
   * Creates an empty grid. No chunk is allocated until a voxel is written.
   *
   * @param size - Scene size in voxels; each axis is an integer from 1 to 256.
   * @throws SceneError `INVALID_SIZE` when an axis is out of range or not an integer.
   */
  constructor(size: Vec3) {
    assertValidSize(size);
    this.size = { x: size.x, y: size.y, z: size.z };
    this.chunkCounts = {
      x: Math.ceil(size.x / CHUNK_SIZE),
      y: Math.ceil(size.y / CHUNK_SIZE),
      z: Math.ceil(size.z / CHUNK_SIZE),
    };
    const chunkTotal = this.chunkCounts.x * this.chunkCounts.y * this.chunkCounts.z;
    this.chunks = new Array<StoredChunk | undefined>(chunkTotal).fill(undefined);
  }

  /** Number of filled voxels in the grid. */
  get voxelCount(): number {
    return this.filledCount;
  }

  /**
   * Counts the voxels that belong to a build step.
   *
   * @param step - Build step, 1 to 65535.
   * @returns The number of voxels carrying that step; 0 for any other value. The count
   *   is maintained on each write, so reading it costs nothing whatever the scene size.
   */
  countVoxelsOfStep(step: number): number {
    if (!Number.isInteger(step) || step < FIRST_STEP) return 0;
    return this.stepCounts[step] ?? 0;
  }

  /**
   * Tells whether a position is a cell of the grid.
   *
   * @param x - Position on the x axis.
   * @param y - Position on the y axis.
   * @param z - Position on the z axis.
   * @returns `true` when the three coordinates are integers inside the scene size.
   */
  contains(x: number, y: number, z: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      Number.isInteger(z) &&
      x >= 0 &&
      y >= 0 &&
      z >= 0 &&
      x < this.size.x &&
      y < this.size.y &&
      z < this.size.z
    );
  }

  /**
   * Reads the color index of a cell.
   *
   * @param x - Position on the x axis.
   * @param y - Position on the y axis.
   * @param z - Position on the z axis.
   * @returns The color index, 1 to 255, or 0 when the cell is empty or outside the grid
   *   (so that neighbor lookups at the border need no special case).
   */
  getColor(x: number, y: number, z: number): number {
    const chunk = this.chunkOfVoxel(x, y, z);
    if (chunk === undefined) return EMPTY_COLOR;
    return chunk.colors[voxelLocalIndex(x, y, z)] ?? EMPTY_COLOR;
  }

  /**
   * Reads the build step of a cell.
   *
   * @param x - Position on the x axis.
   * @param y - Position on the y axis.
   * @param z - Position on the z axis.
   * @returns The step, 1 to 65535, or 0 when the cell is empty or outside the grid.
   */
  getStep(x: number, y: number, z: number): number {
    const chunk = this.chunkOfVoxel(x, y, z);
    if (chunk === undefined) return 0;
    return chunk.steps[voxelLocalIndex(x, y, z)] ?? 0;
  }

  /**
   * Reads the color index and the step of a cell at once.
   *
   * @param x - Position on the x axis.
   * @param y - Position on the y axis.
   * @param z - Position on the z axis.
   * @returns The voxel, or the empty voxel when the cell is empty or outside the grid.
   */
  getVoxel(x: number, y: number, z: number): Voxel {
    const color = this.getColor(x, y, z);
    if (color === EMPTY_COLOR) return EMPTY_VOXEL;
    return { color, step: this.getStep(x, y, z) };
  }

  /**
   * Writes a cell: fills it, repaints it, changes its step, or empties it.
   *
   * @param x - Position on the x axis, inside the grid.
   * @param y - Position on the y axis, inside the grid.
   * @param z - Position on the z axis, inside the grid.
   * @param color - Color index from 1 to 255, or 0 to empty the cell.
   * @param step - Build step from 1 to 65535; must be 0 when `color` is 0.
   * @throws SceneError `OUT_OF_BOUNDS` when the position is outside the grid,
   *   `INVALID_COLOR_INDEX` or `INVALID_STEP` when the voxel is not storable.
   * @remarks When the cell actually changes, its chunk is flagged as modified, and so is
   *   each already allocated chunk that touches the cell by a face, an edge or a corner:
   *   the visible faces of a face neighbor depend on this cell, and so does the per-vertex
   *   ambient occlusion of every chunk around it. Writing the value a cell already holds
   *   flags nothing.
   */
  setVoxel(x: number, y: number, z: number, color: number, step: number): void {
    if (!this.contains(x, y, z)) {
      throw new SceneError(
        'OUT_OF_BOUNDS',
        `Position (${String(x)}, ${String(y)}, ${String(z)}) is outside the ${String(this.size.x)}x${String(this.size.y)}x${String(this.size.z)} grid.`,
      );
    }
    assertValidVoxel(color, step);

    const cx = x >> CHUNK_SHIFT;
    const cy = y >> CHUNK_SHIFT;
    const cz = z >> CHUNK_SHIFT;
    const slot = this.chunkSlot(cx, cy, cz);
    let chunk = this.chunks[slot];
    if (chunk === undefined) {
      // Emptying a cell of a chunk that was never written changes nothing.
      if (color === EMPTY_COLOR) return;
      chunk = {
        colors: new Uint8Array(CHUNK_VOLUME),
        steps: new Uint16Array(CHUNK_VOLUME),
        dirty: false,
      };
      this.chunks[slot] = chunk;
    }

    const local = voxelLocalIndex(x, y, z);
    const previousColor = chunk.colors[local] ?? EMPTY_COLOR;
    const previousStep = chunk.steps[local] ?? 0;
    if (previousColor === color && previousStep === step) return;

    chunk.colors[local] = color;
    chunk.steps[local] = step;
    if (previousColor === EMPTY_COLOR) this.filledCount += 1;
    else this.stepCounts[previousStep] = (this.stepCounts[previousStep] ?? 0) - 1;
    if (color === EMPTY_COLOR) this.filledCount -= 1;
    else this.stepCounts[step] = (this.stepCounts[step] ?? 0) + 1;

    chunk.dirty = true;
    this.flagTouchingChunks(cx, cy, cz, x & CHUNK_MASK, y & CHUNK_MASK, z & CHUNK_MASK);
  }

  /**
   * Converts a position into the linear index used by commands to designate a cell.
   *
   * @param x - Position on the x axis, inside the grid.
   * @param y - Position on the y axis, inside the grid.
   * @param z - Position on the z axis, inside the grid.
   * @returns `x + size.x * (y + size.y * z)`.
   * @throws SceneError `OUT_OF_BOUNDS` when the position is outside the grid.
   */
  voxelIndex(x: number, y: number, z: number): number {
    if (!this.contains(x, y, z)) {
      throw new SceneError(
        'OUT_OF_BOUNDS',
        `Position (${String(x)}, ${String(y)}, ${String(z)}) is outside the ${String(this.size.x)}x${String(this.size.y)}x${String(this.size.z)} grid.`,
      );
    }
    return x + this.size.x * (y + this.size.y * z);
  }

  /**
   * Converts a linear index back into a position; inverse of {@link VoxelGrid.voxelIndex}.
   *
   * @param index - Linear index, an integer from 0 to `size.x * size.y * size.z - 1`.
   * @returns The position of the cell.
   * @throws SceneError `OUT_OF_BOUNDS` when the index designates no cell of the grid.
   */
  voxelPosition(index: number): Vec3 {
    const cellTotal = this.size.x * this.size.y * this.size.z;
    if (!Number.isInteger(index) || index < 0 || index >= cellTotal) {
      throw new SceneError(
        'OUT_OF_BOUNDS',
        `Voxel index ${String(index)} is outside the grid: expected an integer from 0 to ${String(cellTotal - 1)}.`,
      );
    }
    const x = index % this.size.x;
    const rest = (index - x) / this.size.x;
    const y = rest % this.size.y;
    return { x, y, z: (rest - y) / this.size.y };
  }

  /**
   * Iterates over every filled voxel of the grid.
   *
   * @returns An iterator of positions with their color index and step. Voxels come chunk
   *   by chunk, not in a globally sorted order. The grid must not be written during the
   *   iteration.
   */
  *filledVoxels(): IterableIterator<FilledVoxel> {
    for (const coord of this.chunkCoords()) {
      const chunk = this.chunks[this.chunkSlot(coord.cx, coord.cy, coord.cz)];
      if (chunk === undefined) continue;
      for (let local = 0; local < CHUNK_VOLUME; local += 1) {
        const color = chunk.colors[local] ?? EMPTY_COLOR;
        if (color === EMPTY_COLOR) continue;
        yield {
          x: coord.cx * CHUNK_SIZE + (local & CHUNK_MASK),
          y: coord.cy * CHUNK_SIZE + ((local >> CHUNK_SHIFT) & CHUNK_MASK),
          z: coord.cz * CHUNK_SIZE + (local >> (2 * CHUNK_SHIFT)),
          color,
          step: chunk.steps[local] ?? 0,
        };
      }
    }
  }

  /**
   * Gives direct read access to the storage of a chunk, for meshing.
   *
   * @param cx - Chunk position on the x axis.
   * @param cy - Chunk position on the y axis.
   * @param cz - Chunk position on the z axis.
   * @returns The chunk, or `undefined` when it was never written or lies outside the
   *   chunk lattice. Cells beyond the scene size inside a border chunk are always empty.
   */
  getChunk(cx: number, cy: number, cz: number): Chunk | undefined {
    if (!this.hasChunkCoord(cx, cy, cz)) return undefined;
    return this.chunks[this.chunkSlot(cx, cy, cz)];
  }

  /**
   * Lists the chunks modified since they were last acknowledged.
   *
   * @returns The coordinates of every modified chunk; empty when nothing changed. The
   *   flags stay set until {@link VoxelGrid.acknowledgeDirtyChunks} is called.
   */
  listDirtyChunks(): ChunkCoord[] {
    const dirty: ChunkCoord[] = [];
    for (const coord of this.chunkCoords()) {
      if (this.chunks[this.chunkSlot(coord.cx, coord.cy, coord.cz)]?.dirty === true) {
        dirty.push(coord);
      }
    }
    return dirty;
  }

  /**
   * Clears the modified flag of the given chunks, once the caller has processed them.
   *
   * @param chunks - Chunks to acknowledge, usually (part of) the result of
   *   {@link VoxelGrid.listDirtyChunks}. Coordinates of unallocated or unknown chunks are
   *   ignored.
   */
  acknowledgeDirtyChunks(chunks: readonly ChunkCoord[]): void {
    for (const { cx, cy, cz } of chunks) {
      if (!this.hasChunkCoord(cx, cy, cz)) continue;
      const chunk = this.chunks[this.chunkSlot(cx, cy, cz)];
      if (chunk !== undefined) chunk.dirty = false;
    }
  }

  /** Tells whether integer chunk coordinates designate a chunk of the lattice. */
  private hasChunkCoord(cx: number, cy: number, cz: number): boolean {
    return (
      Number.isInteger(cx) &&
      Number.isInteger(cy) &&
      Number.isInteger(cz) &&
      cx >= 0 &&
      cy >= 0 &&
      cz >= 0 &&
      cx < this.chunkCounts.x &&
      cy < this.chunkCounts.y &&
      cz < this.chunkCounts.z
    );
  }

  /** Index of a chunk in the flat chunk table; coordinates must be inside the lattice. */
  private chunkSlot(cx: number, cy: number, cz: number): number {
    return cx + this.chunkCounts.x * (cy + this.chunkCounts.y * cz);
  }

  /** Chunk holding a voxel position, or `undefined` if unallocated or outside the grid. */
  private chunkOfVoxel(x: number, y: number, z: number): StoredChunk | undefined {
    if (!this.contains(x, y, z)) return undefined;
    return this.chunks[
      this.chunkSlot(x >> CHUNK_SHIFT, y >> CHUNK_SHIFT, z >> CHUNK_SHIFT)
    ];
  }

  /** Coordinates of every chunk of the lattice, allocated or not, in table order. */
  private *chunkCoords(): IterableIterator<ChunkCoord> {
    for (let cz = 0; cz < this.chunkCounts.z; cz += 1) {
      for (let cy = 0; cy < this.chunkCounts.y; cy += 1) {
        for (let cx = 0; cx < this.chunkCounts.x; cx += 1) {
          yield { cx, cy, cz };
        }
      }
    }
  }

  /**
   * Flags the allocated chunks that touch a cell lying on the border of its chunk, by a
   * face, an edge or a corner. Edge and corner neighbors matter because the ambient
   * occlusion of a vertex reads the cells diagonal to its face. Unallocated neighbors are
   * skipped: they hold no voxel, so nothing to mesh again.
   */
  private flagTouchingChunks(
    cx: number,
    cy: number,
    cz: number,
    lx: number,
    ly: number,
    lz: number,
  ): void {
    const offsetsX = borderOffsets(lx);
    const offsetsY = borderOffsets(ly);
    const offsetsZ = borderOffsets(lz);
    for (const dz of offsetsZ) {
      for (const dy of offsetsY) {
        for (const dx of offsetsX) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          this.flagChunk(cx + dx, cy + dy, cz + dz);
        }
      }
    }
  }

  /** Flags a chunk as modified when it exists and is allocated. */
  private flagChunk(cx: number, cy: number, cz: number): void {
    if (!this.hasChunkCoord(cx, cy, cz)) return;
    const chunk = this.chunks[this.chunkSlot(cx, cy, cz)];
    if (chunk !== undefined) chunk.dirty = true;
  }
}

/** Index of a voxel position inside the arrays of the chunk that holds it. */
function voxelLocalIndex(x: number, y: number, z: number): number {
  return chunkLocalIndex(x & CHUNK_MASK, y & CHUNK_MASK, z & CHUNK_MASK);
}

/**
 * Lists the chunk offsets reached from a local coordinate on one axis: the chunk itself
 * (0), plus the previous chunk when the cell is on the low border, or the next one when it
 * is on the high border.
 */
function borderOffsets(local: number): readonly number[] {
  if (local === 0) return [-1, 0];
  if (local === CHUNK_MASK) return [0, 1];
  return [0];
}
