/**
 * Bounds of the model a viewport shows: the box that holds the voxels of the build steps
 * up to a threshold, worked out of the mesh data of the chunks so that no voxel is read
 * again. The maquette preview aims its shadow map at that box.
 * Exposes `ModelBounds`, `StepBounds`, `boundsByStep` (one chunk, once per meshing) and
 * `boundsUpToStep` (the whole model, at a step threshold). Pure computation on plain
 * arrays; the engine keeps the bounds of each chunk next to its mesh.
 */
import type { Vec3 } from '../../scene';

/** An axis-aligned box, in scene units (1 unit = 1 voxel). */
export interface ModelBounds {
  /** Corner of the box with the lowest coordinates. */
  readonly min: Vec3;
  /** Corner of the box with the highest coordinates. */
  readonly max: Vec3;
}

/** Box of the voxels of one build step, among those a mesh is made of. */
export interface StepBounds {
  /** Build step of the voxels. */
  readonly step: number;
  /** Box that holds them. */
  readonly bounds: ModelBounds;
}

/** A box being grown around the points it is given. */
interface GrowingBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/**
 * Finds, for each build step met in the mesh of a chunk, the box of the faces of that
 * step.
 *
 * The chunk mesher keeps every face a step threshold can show: the outermost voxels of
 * the steps up to any threshold always have a face in the mesh. The boxes of the steps
 * up to a threshold, joined, are therefore exactly the box of the voxels shown at that
 * threshold, voxels buried under others included.
 *
 * @param positions - Vertex positions of the mesh, 3 numbers per vertex
 *   (`ChunkMeshData.positions`).
 * @param steps - Build step of the voxel each vertex belongs to, 1 number per vertex
 *   (`ChunkMeshData.steps`).
 * @returns One entry per step, in no particular order; empty for a mesh without vertex.
 */
export function boundsByStep(positions: Float32Array, steps: Float32Array): StepBounds[] {
  const boxes = new Map<number, GrowingBox>();
  // Consecutive vertices mostly share their step: the last box is tried first.
  let lastStep = Number.NaN;
  let box: GrowingBox | undefined;
  for (let vertex = 0; vertex < steps.length; vertex += 1) {
    const step = steps[vertex] ?? 0;
    if (step !== lastStep || box === undefined) {
      lastStep = step;
      box = boxes.get(step);
      if (box === undefined) {
        box = {
          minX: Infinity,
          minY: Infinity,
          minZ: Infinity,
          maxX: -Infinity,
          maxY: -Infinity,
          maxZ: -Infinity,
        };
        boxes.set(step, box);
      }
    }
    const x = positions[vertex * 3] ?? 0;
    const y = positions[vertex * 3 + 1] ?? 0;
    const z = positions[vertex * 3 + 2] ?? 0;
    if (x < box.minX) box.minX = x;
    if (y < box.minY) box.minY = y;
    if (z < box.minZ) box.minZ = z;
    if (x > box.maxX) box.maxX = x;
    if (y > box.maxY) box.maxY = y;
    if (z > box.maxZ) box.maxZ = z;
  }
  return Array.from(boxes, ([step, grown]) => ({
    step,
    bounds: {
      min: { x: grown.minX, y: grown.minY, z: grown.minZ },
      max: { x: grown.maxX, y: grown.maxY, z: grown.maxZ },
    },
  }));
}

/**
 * Joins the boxes of the build steps up to a threshold, over every chunk of a model.
 *
 * @param chunks - Boxes by step of each chunk, from {@link boundsByStep}.
 * @param maxStep - Last build step shown; the boxes of later steps are left out.
 * @returns The box of the voxels shown, or `null` when none is.
 */
export function boundsUpToStep(
  chunks: Iterable<readonly StepBounds[]>,
  maxStep: number,
): ModelBounds | null {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  let found = false;
  for (const chunk of chunks) {
    for (const { step, bounds } of chunk) {
      if (step > maxStep) continue;
      found = true;
      min.x = Math.min(min.x, bounds.min.x);
      min.y = Math.min(min.y, bounds.min.y);
      min.z = Math.min(min.z, bounds.min.z);
      max.x = Math.max(max.x, bounds.max.x);
      max.y = Math.max(max.y, bounds.max.y);
      max.z = Math.max(max.z, bounds.max.z);
    }
  }
  return found ? { min, max } : null;
}
