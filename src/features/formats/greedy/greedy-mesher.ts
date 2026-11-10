/**
 * Greedy mesher of the export: turns the whole voxel grid into one mesh per build step,
 * where coplanar faces of the same color are merged into the largest possible rectangles.
 * Exposes `meshSteps` and the `StepMeshData` it returns. Pure computation on the scene
 * model: no Three.js object, so it runs in unit tests. It works on the whole grid, not
 * chunk by chunk, so rectangles cross chunk borders. The editing view uses another
 * mesher (one square per face, per chunk); see the viewport feature.
 */
import { EMPTY_COLOR, type Palette, type VoxelGrid } from '../../scene';

/** Vertex data of the voxels of one build step. */
export interface StepMeshData {
  /** Build step the mesh belongs to, 1 or more. */
  readonly step: number;
  /**
   * Vertex positions in grid units (1 unit = 1 voxel), 3 numbers per vertex. The origin
   * is the corner (0, 0, 0) of the grid and the axes are those of the grid (y up).
   */
  readonly positions: Float32Array;
  /** Unit face normals, 3 numbers per vertex. */
  readonly normals: Float32Array;
  /** Linear RGB colors from 0 to 1, 3 numbers per vertex: the palette color of the face. */
  readonly colors: Float32Array;
  /** Triangle list, 6 indices per rectangle, counter-clockwise seen from outside. */
  readonly indices: Uint32Array;
  /** Number of rectangles produced (4 vertices and 2 triangles each). */
  readonly quadCount: number;
}

const CHANNEL_MAX = 255;

/** Linear value of each 8-bit sRGB channel value; vertex colors are expected linear. */
const SRGB_TO_LINEAR = Float32Array.from({ length: CHANNEL_MAX + 1 }, (_, value) => {
  const encoded = value / CHANNEL_MAX;
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
});

/**
 * Number of color indexes a mask key reserves: a visible face is identified by
 * `step * COLOR_KEY_RANGE + color`, which is unique because a color index fits in 1 byte.
 */
const COLOR_KEY_RANGE = 256;

/** Mask value of a cell that shows no face in the direction being meshed. */
const NO_FACE = 0;

type Triple = [number, number, number];

/**
 * Dense copy of the filled part of the grid, padded with one empty cell on every side so
 * that neighbor lookups need no bounds check.
 */
interface DenseVoxels {
  /** Grid position of the cell stored at padded position (1, 1, 1). */
  readonly origin: Triple;
  /** Number of cells of the filled part on each axis, without the padding. */
  readonly extent: Triple;
  /** Index offset between two cells adjacent along x, y and z. */
  readonly stride: Triple;
  /** Color index of each padded cell, 0 = empty. */
  readonly colors: Uint8Array;
  /** Build step of each padded cell, 0 = empty. */
  readonly steps: Uint16Array;
}

/** Vertex data of one step while it is being filled. */
interface StepMeshBuilder {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
  readonly indices: number[];
}

/**
 * Copies the bounding box of the filled voxels into dense arrays.
 *
 * @param grid - Grid to read.
 * @returns The dense copy, or `undefined` when the grid holds no voxel.
 */
function copyFilledVoxels(grid: VoxelGrid): DenseVoxels | undefined {
  if (grid.voxelCount === 0) return undefined;

  const min: Triple = [Infinity, Infinity, Infinity];
  const max: Triple = [-Infinity, -Infinity, -Infinity];
  for (const { x, y, z } of grid.filledVoxels()) {
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    min[2] = Math.min(min[2], z);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
    max[2] = Math.max(max[2], z);
  }

  const extent: Triple = [max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1];
  const stride: Triple = [1, extent[0] + 2, (extent[0] + 2) * (extent[1] + 2)];
  const cellTotal = stride[2] * (extent[2] + 2);
  const colors = new Uint8Array(cellTotal);
  const steps = new Uint16Array(cellTotal);
  for (const { x, y, z, color, step } of grid.filledVoxels()) {
    const cell =
      (x - min[0] + 1) * stride[0] +
      (y - min[1] + 1) * stride[1] +
      (z - min[2] + 1) * stride[2];
    colors[cell] = color;
    steps[cell] = step;
  }
  return { origin: min, extent, stride, colors, steps };
}

/**
 * Fills the mask of one slice: for each cell of the slice, the key of the face it shows
 * in the meshed direction, or `NO_FACE`.
 *
 * A face between two filled voxels is left out only when the step of the neighbor is
 * lower than or equal to the step of the voxel: the neighbor is then visible whenever the
 * voxel is. A neighbor of a later step keeps the face, so that the mesh of a step stays
 * closed while the later steps are hidden. This is the rule of the editing mesher.
 *
 * @param voxels - Dense copy of the grid.
 * @param mask - Mask to fill, `width * height` values, row after row.
 * @param sliceStart - Index of the padded cell at mask position (0, 0).
 * @param neighborOffset - Index offset from a cell to the cell in front of its face.
 * @param uStride - Index offset between two cells adjacent along the mask columns.
 * @param vStride - Index offset between two cells adjacent along the mask rows.
 * @param width - Number of mask columns.
 * @param height - Number of mask rows.
 * @returns Whether the slice shows at least one face.
 */
function fillSliceMask(
  voxels: DenseVoxels,
  mask: Int32Array,
  sliceStart: number,
  neighborOffset: number,
  uStride: number,
  vStride: number,
  width: number,
  height: number,
): boolean {
  const { colors, steps } = voxels;
  let hasFace = false;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const cell = sliceStart + column * uStride + row * vStride;
      const color = colors[cell] ?? EMPTY_COLOR;
      let key = NO_FACE;
      if (color !== EMPTY_COLOR) {
        const step = steps[cell] ?? 0;
        const neighbor = cell + neighborOffset;
        const hidden =
          (colors[neighbor] ?? EMPTY_COLOR) !== EMPTY_COLOR &&
          (steps[neighbor] ?? 0) <= step;
        if (!hidden) {
          key = step * COLOR_KEY_RANGE + color;
          hasFace = true;
        }
      }
      mask[column + row * width] = key;
    }
  }
  return hasFace;
}

/**
 * Meshes the whole grid for the export, one mesh per build step.
 *
 * For each of the six face directions and each slice of the grid, the visible faces are
 * merged greedily: a rectangle grows along the first tangent axis, then along the second,
 * as long as every face it covers belongs to the same step and has the same color index.
 * Faces of different steps or of different color indexes are never merged, even when two
 * palette entries hold the same color. Merging leaves T-junctions between rectangles of
 * different sizes, which is expected for a rendered model.
 *
 * Face visibility follows the rule of the editing mesher: a face between two filled
 * voxels is left out only when the step of the neighbor is lower than or equal to the
 * step of the voxel. The mesh of step n is therefore closed when only the steps up to n
 * are shown.
 *
 * @param grid - Grid to read; it is not modified and its modified flags are untouched.
 * @param palette - Colors of the scene; the alpha channel is ignored (opaque voxels).
 * @returns One mesh per step that shows at least one face, sorted by step. Steps without
 *   voxels are absent; the array is empty when the grid is empty.
 */
export function meshSteps(grid: VoxelGrid, palette: Palette): StepMeshData[] {
  const voxels = copyFilledVoxels(grid);
  if (voxels === undefined) return [];

  const builders = new Map<number, StepMeshBuilder>();
  const builderOf = (step: number): StepMeshBuilder => {
    let builder = builders.get(step);
    if (builder === undefined) {
      builder = { positions: [], normals: [], colors: [], indices: [] };
      builders.set(step, builder);
    }
    return builder;
  };

  const { origin, extent, stride } = voxels;
  const corner: Triple = [0, 0, 0];
  const normal: Triple = [0, 0, 0];

  for (let axis = 0; axis < 3; axis += 1) {
    // Cyclic order: `uAxis` cross `vAxis` gives the positive direction of `axis`.
    const uAxis = (axis + 1) % 3;
    const vAxis = (axis + 2) % 3;
    const depth = extent[axis] ?? 0;
    const width = extent[uAxis] ?? 0;
    const height = extent[vAxis] ?? 0;
    const axisStride = stride[axis] ?? 0;
    const uStride = stride[uAxis] ?? 0;
    const vStride = stride[vAxis] ?? 0;
    const mask = new Int32Array(width * height);

    for (const sign of [1, -1]) {
      normal[axis] = sign;
      normal[uAxis] = 0;
      normal[vAxis] = 0;

      for (let slice = 0; slice < depth; slice += 1) {
        // Padded position of the first cell of the slice: 1 on the two tangent axes.
        const sliceStart = (slice + 1) * axisStride + uStride + vStride;
        const hasFace = fillSliceMask(
          voxels,
          mask,
          sliceStart,
          sign * axisStride,
          uStride,
          vStride,
          width,
          height,
        );
        if (!hasFace) continue;

        // Faces looking toward the positive side lie on the far side of their voxel.
        const plane = (origin[axis] ?? 0) + slice + (sign > 0 ? 1 : 0);

        for (let row = 0; row < height; row += 1) {
          for (let column = 0; column < width; column += 1) {
            const key = mask[column + row * width] ?? NO_FACE;
            if (key === NO_FACE) continue;

            let quadWidth = 1;
            while (
              column + quadWidth < width &&
              mask[column + quadWidth + row * width] === key
            ) {
              quadWidth += 1;
            }
            let quadHeight = 1;
            grow: while (row + quadHeight < height) {
              for (let offset = 0; offset < quadWidth; offset += 1) {
                if (mask[column + offset + (row + quadHeight) * width] !== key) {
                  break grow;
                }
              }
              quadHeight += 1;
            }
            for (let dv = 0; dv < quadHeight; dv += 1) {
              mask.fill(
                NO_FACE,
                column + (row + dv) * width,
                column + quadWidth + (row + dv) * width,
              );
            }

            const step = Math.floor(key / COLOR_KEY_RANGE);
            const color = palette.getColor(key % COLOR_KEY_RANGE);
            const red = SRGB_TO_LINEAR[color.r] ?? 0;
            const green = SRGB_TO_LINEAR[color.g] ?? 0;
            const blue = SRGB_TO_LINEAR[color.b] ?? 0;

            const builder = builderOf(step);
            const firstVertex = builder.positions.length / 3;
            const u0 = (origin[uAxis] ?? 0) + column;
            const v0 = (origin[vAxis] ?? 0) + row;
            const u1 = u0 + quadWidth;
            const v1 = v0 + quadHeight;
            // Counter-clockwise seen from outside: the corner order is mirrored for the
            // faces that look toward the negative side.
            const corners =
              sign > 0
                ? [u0, v0, u1, v0, u1, v1, u0, v1]
                : [u0, v0, u0, v1, u1, v1, u1, v0];
            for (let index = 0; index < corners.length; index += 2) {
              corner[axis] = plane;
              corner[uAxis] = corners[index] ?? 0;
              corner[vAxis] = corners[index + 1] ?? 0;
              builder.positions.push(corner[0], corner[1], corner[2]);
              builder.normals.push(normal[0], normal[1], normal[2]);
              builder.colors.push(red, green, blue);
            }
            builder.indices.push(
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

  return [...builders.entries()]
    .sort(([stepA], [stepB]) => stepA - stepB)
    .map(([step, builder]) => ({
      step,
      positions: Float32Array.from(builder.positions),
      normals: Float32Array.from(builder.normals),
      colors: Float32Array.from(builder.colors),
      indices: Uint32Array.from(builder.indices),
      quadCount: builder.indices.length / 6,
    }));
}
