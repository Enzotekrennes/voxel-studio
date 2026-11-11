/**
 * Weight of a scene for the 3D view, estimated before the scene is opened. A valid file
 * can describe a scene whose mesh would freeze or crash the tab: a 256³ checkerboard is
 * 34 MB as a `.vox` file and shows 50 million faces. Exposes `countShownFaces`, which
 * counts the faces the editing view would draw without building any mesh,
 * `isTooHeavyToOpen` with its limit `MAX_OPENABLE_FACE_COUNT`, and `TOO_HEAVY_REASON`,
 * the French wording of the limit. Nothing here opens, refuses or reports anything: the
 * callers do, for every scene that comes from outside the editor (opened or imported
 * file, scene saved in the browser).
 */
import { CHUNK_SIZE, chunkLocalIndex, type VoxelGrid } from '../scene';

/** Number of faces of a voxel: the most one voxel can show. */
const FACES_PER_VOXEL = 6;

/**
 * Most faces a scene may show and still be opened.
 *
 * The editor is tuned for scenes of about 200 000 voxels. The reference scene of that
 * size shows about 95 000 faces and a completely filled 256³ grid 393 216, because most
 * voxels of a real model are buried. The limit is twice what 200 000 voxels can show at
 * worst (each one isolated, six faces: 1 200 000): any scene of up to 400 000 voxels
 * opens whatever its shape, and a bigger one as long as most of its voxels are buried.
 *
 * At the limit the mesh takes a few tenths of a second to build and about 560 MB of
 * vertex data (232 bytes per face: four vertices of 13 numbers and six indexes, 4 bytes
 * each), plus the copy held by the graphics card: heavy, but a desktop browser gets
 * through it. The 256³ checkerboard would need 11 GB.
 */
export const MAX_OPENABLE_FACE_COUNT = 2_400_000;

/**
 * The limit worded in French, to put in parentheses in the message that refuses a scene:
 * "plus de 2,4 millions de faces visibles".
 */
export const TOO_HEAVY_REASON = `plus de ${(MAX_OPENABLE_FACE_COUNT / 1_000_000).toLocaleString('fr-FR')} millions de faces visibles`;

/** Index offset between two cells of a chunk adjacent along each axis. */
const X_STRIDE = chunkLocalIndex(1, 0, 0);
const Y_STRIDE = chunkLocalIndex(0, 1, 0);
const Z_STRIDE = chunkLocalIndex(0, 0, 1);

/** Last local coordinate of a chunk on an axis. */
const LAST = CHUNK_SIZE - 1;

/** Build steps of the six chunks that share a face with a chunk; absent when unwritten. */
interface AdjacentSteps {
  readonly xBefore: Uint16Array | undefined;
  readonly xAfter: Uint16Array | undefined;
  readonly yBefore: Uint16Array | undefined;
  readonly yAfter: Uint16Array | undefined;
  readonly zBefore: Uint16Array | undefined;
  readonly zAfter: Uint16Array | undefined;
}

/**
 * Tells whether the editing view draws a face, with the rule of its chunk mesher
 * (`viewport/chunk-mesher.ts`): a face is hidden only by a voxel of the same build step
 * or of an earlier one, which is shown whenever the voxel is.
 *
 * @param step - Build step of the voxel, 1 or more.
 * @param front - Build step of the cell in front of the face; 0 or `undefined` when that
 *   cell is empty or outside the grid.
 * @returns `true` when the face is drawn.
 */
function showsFace(step: number, front: number | undefined): boolean {
  return front === undefined || front === 0 || front > step;
}

/**
 * Counts the faces shown by the voxels of one chunk.
 *
 * @param steps - Build step of each cell of the chunk, 0 for an empty cell.
 * @param adjacent - Build steps of the chunks around it, read for the cells that lie on
 *   a border of the chunk.
 * @returns The number of faces the editing view draws for this chunk.
 */
function countChunkFaces(steps: Uint16Array, adjacent: AdjacentSteps): number {
  let count = 0;
  for (let lz = 0; lz <= LAST; lz += 1) {
    for (let ly = 0; ly <= LAST; ly += 1) {
      const row = chunkLocalIndex(0, ly, lz);
      const rowInside = lz > 0 && lz < LAST && ly > 0 && ly < LAST;
      for (let lx = 0; lx <= LAST; lx += 1) {
        const local = row + lx * X_STRIDE;
        const step = steps[local] ?? 0;
        if (step === 0) continue;
        // One statement per face rather than a loop over a list: this runs for every
        // voxel of the scene and must allocate nothing.
        if (rowInside && lx > 0 && lx < LAST) {
          // Away from the borders, the six cells in front are in this chunk.
          if (showsFace(step, steps[local - X_STRIDE])) count += 1;
          if (showsFace(step, steps[local + X_STRIDE])) count += 1;
          if (showsFace(step, steps[local - Y_STRIDE])) count += 1;
          if (showsFace(step, steps[local + Y_STRIDE])) count += 1;
          if (showsFace(step, steps[local - Z_STRIDE])) count += 1;
          if (showsFace(step, steps[local + Z_STRIDE])) count += 1;
          continue;
        }
        // The cell in front of a border face is on the opposite border of the next chunk.
        const xBefore =
          lx > 0 ? steps[local - X_STRIDE] : adjacent.xBefore?.[local + LAST * X_STRIDE];
        const xAfter =
          lx < LAST
            ? steps[local + X_STRIDE]
            : adjacent.xAfter?.[local - LAST * X_STRIDE];
        const yBefore =
          ly > 0 ? steps[local - Y_STRIDE] : adjacent.yBefore?.[local + LAST * Y_STRIDE];
        const yAfter =
          ly < LAST
            ? steps[local + Y_STRIDE]
            : adjacent.yAfter?.[local - LAST * Y_STRIDE];
        const zBefore =
          lz > 0 ? steps[local - Z_STRIDE] : adjacent.zBefore?.[local + LAST * Z_STRIDE];
        const zAfter =
          lz < LAST
            ? steps[local + Z_STRIDE]
            : adjacent.zAfter?.[local - LAST * Z_STRIDE];
        if (showsFace(step, xBefore)) count += 1;
        if (showsFace(step, xAfter)) count += 1;
        if (showsFace(step, yBefore)) count += 1;
        if (showsFace(step, yAfter)) count += 1;
        if (showsFace(step, zBefore)) count += 1;
        if (showsFace(step, zAfter)) count += 1;
      }
    }
  }
  return count;
}

/**
 * Counts the faces the editing view would draw for a grid, without building any mesh:
 * the grid is only read, chunk by chunk, and nothing is allocated in proportion to the
 * result. The count is the sum of the `faceCount` the chunk mesher gives for each chunk.
 *
 * @param grid - Grid to read; it is not modified.
 * @param stopAbove - Count above which the answer is known to be "too many" and the scan
 *   stops; no limit by default.
 * @returns The exact number of faces when it is at most `stopAbove`; otherwise some
 *   number above `stopAbove`, reached at the chunk where the scan stopped.
 * @remarks Reads each cell of the written chunks once: at most 256³ cells, a fraction of
 *   a second, whatever the number of faces.
 */
export function countShownFaces(
  grid: VoxelGrid,
  stopAbove: number = Number.POSITIVE_INFINITY,
): number {
  const stepsOf = (cx: number, cy: number, cz: number): Uint16Array | undefined =>
    grid.getChunk(cx, cy, cz)?.steps;
  let count = 0;
  for (let cz = 0; cz < grid.chunkCounts.z; cz += 1) {
    for (let cy = 0; cy < grid.chunkCounts.y; cy += 1) {
      for (let cx = 0; cx < grid.chunkCounts.x; cx += 1) {
        const steps = stepsOf(cx, cy, cz);
        if (steps === undefined) continue;
        count += countChunkFaces(steps, {
          xBefore: stepsOf(cx - 1, cy, cz),
          xAfter: stepsOf(cx + 1, cy, cz),
          yBefore: stepsOf(cx, cy - 1, cz),
          yAfter: stepsOf(cx, cy + 1, cz),
          zBefore: stepsOf(cx, cy, cz - 1),
          zAfter: stepsOf(cx, cy, cz + 1),
        });
        if (count > stopAbove) return count;
      }
    }
  }
  return count;
}

/**
 * Tells whether a scene shows too many faces to be opened: more than
 * {@link MAX_OPENABLE_FACE_COUNT}. Call it on a scene read from a file or from the
 * browser storage, before the scene is handed to the editor.
 *
 * @param grid - Grid of the scene to check; it is not modified.
 * @returns `true` when the scene must be refused.
 * @remarks A scene too small to reach the limit, whatever its shape, is accepted without
 *   being scanned; the scan of a bigger one stops as soon as the limit is passed.
 */
export function isTooHeavyToOpen(grid: VoxelGrid): boolean {
  if (grid.voxelCount * FACES_PER_VOXEL <= MAX_OPENABLE_FACE_COUNT) return false;
  return countShownFaces(grid, MAX_OPENABLE_FACE_COUNT) > MAX_OPENABLE_FACE_COUNT;
}
