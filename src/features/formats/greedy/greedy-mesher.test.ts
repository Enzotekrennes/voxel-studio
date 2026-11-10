/**
 * Unit tests of the greedy mesher: merged rectangles, no merge across colors or steps,
 * rectangles crossing chunk borders, hidden-face rule with build steps, vertex data.
 */
import { describe, expect, test } from 'vitest';

import { Palette, VoxelGrid, type Vec3 } from '../../scene';

import { meshSteps, type StepMeshData } from './greedy-mesher';

const COLOR = 20;
const OTHER_COLOR = 40;

/**
 * Fills a box of the grid with one color and one step.
 *
 * @param grid - Grid to write.
 * @param min - First corner of the box, included.
 * @param max - Opposite corner of the box, included.
 * @param color - Color index of the voxels.
 * @param step - Build step of the voxels.
 */
function fillBox(
  grid: VoxelGrid,
  min: Vec3,
  max: Vec3,
  color: number,
  step: number,
): void {
  for (let z = min.z; z <= max.z; z += 1) {
    for (let y = min.y; y <= max.y; y += 1) {
      for (let x = min.x; x <= max.x; x += 1) {
        grid.setVoxel(x, y, z, color, step);
      }
    }
  }
}

/**
 * Finds the mesh of a step in the result of the mesher.
 *
 * @param meshes - Result of `meshSteps`.
 * @param step - Step to look for.
 * @returns The mesh of that step.
 * @throws Error when the step has no mesh.
 */
function meshOfStep(meshes: readonly StepMeshData[], step: number): StepMeshData {
  const mesh = meshes.find((candidate) => candidate.step === step);
  if (mesh === undefined) throw new Error(`No mesh for step ${String(step)}.`);
  return mesh;
}

/** One rectangle of a mesh, described by its normal and its bounding box. */
interface Quad {
  readonly normal: readonly number[];
  readonly min: readonly number[];
  readonly max: readonly number[];
}

/**
 * Lists the rectangles of a mesh.
 *
 * @param mesh - Mesh to read.
 * @returns One entry per rectangle, in emission order.
 */
function quadsOf(mesh: StepMeshData): Quad[] {
  const quads: Quad[] = [];
  for (let vertex = 0; vertex < mesh.positions.length / 3; vertex += 4) {
    const corners = [0, 1, 2, 3].map((corner) =>
      Array.from(
        mesh.positions.subarray((vertex + corner) * 3, (vertex + corner) * 3 + 3),
      ),
    );
    quads.push({
      normal: Array.from(mesh.normals.subarray(vertex * 3, vertex * 3 + 3)),
      min: [0, 1, 2].map((axis) => Math.min(...corners.map((c) => c[axis] ?? 0))),
      max: [0, 1, 2].map((axis) => Math.max(...corners.map((c) => c[axis] ?? 0))),
    });
  }
  return quads;
}

/**
 * Sums the area of the rectangles of a mesh that look in one direction.
 *
 * @param mesh - Mesh to read.
 * @param normal - Direction of the faces to keep.
 * @returns The area, in voxel faces.
 */
function areaToward(mesh: StepMeshData, normal: readonly number[]): number {
  return quadsOf(mesh)
    .filter((quad) => quad.normal.every((value, axis) => value === normal[axis]))
    .reduce((area, quad) => {
      const sides = [0, 1, 2]
        .map((axis) => (quad.max[axis] ?? 0) - (quad.min[axis] ?? 0))
        .filter((side) => side > 0);
      return area + (sides[0] ?? 0) * (sides[1] ?? 0);
    }, 0);
}

describe('merged rectangles', () => {
  test('an empty grid gives no mesh', () => {
    expect(meshSteps(new VoxelGrid({ x: 16, y: 16, z: 16 }), new Palette())).toEqual([]);
  });

  test('a single voxel gives 6 rectangles and 12 triangles', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    grid.setVoxel(3, 4, 5, COLOR, 1);

    const meshes = meshSteps(grid, new Palette());

    expect(meshes).toHaveLength(1);
    const mesh = meshOfStep(meshes, 1);
    expect(mesh.quadCount).toBe(6);
    expect(mesh.positions).toHaveLength(6 * 4 * 3);
    expect(mesh.normals).toHaveLength(6 * 4 * 3);
    expect(mesh.colors).toHaveLength(6 * 4 * 3);
    expect(mesh.indices).toHaveLength(6 * 6);
    expect(Math.min(...mesh.positions)).toBe(3);
    expect(Math.max(...mesh.positions)).toBe(6);
  });

  test('a full 10x10x1 wall of one color and one step gives 12 triangles', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    fillBox(grid, { x: 2, y: 0, z: 5 }, { x: 11, y: 9, z: 5 }, COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, new Palette()), 1);

    expect(mesh.quadCount).toBe(6);
    expect(mesh.indices.length / 3).toBe(12);
    const front = quadsOf(mesh).find((quad) => quad.normal[2] === 1);
    expect(front).toEqual({ normal: [0, 0, 1], min: [2, 0, 6], max: [12, 10, 6] });
  });

  test('a rectangle crossing chunk borders is merged', () => {
    const grid = new VoxelGrid({ x: 80, y: 40, z: 8 });
    // 70 voxels along x and 36 along y: three chunks wide, two chunks high.
    fillBox(grid, { x: 5, y: 2, z: 3 }, { x: 74, y: 37, z: 3 }, COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, new Palette()), 1);

    expect(mesh.quadCount).toBe(6);
    const back = quadsOf(mesh).find((quad) => quad.normal[2] === -1);
    expect(back).toEqual({ normal: [0, 0, -1], min: [5, 2, 3], max: [75, 38, 3] });
  });

  test('an L shape is covered without overlap', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    fillBox(grid, { x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 0 }, COLOR, 1);
    fillBox(grid, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 2 }, COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, new Palette()), 1);

    // 6 voxels seen from above: 2 rectangles whose areas add up to 6 faces.
    expect(quadsOf(mesh).filter((quad) => quad.normal[1] === 1)).toHaveLength(2);
    expect(areaToward(mesh, [0, 1, 0])).toBe(6);
    expect(areaToward(mesh, [0, -1, 0])).toBe(6);
  });
});

describe('colors', () => {
  test('faces of two colors are not merged', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    fillBox(grid, { x: 0, y: 0, z: 0 }, { x: 4, y: 9, z: 0 }, COLOR, 1);
    fillBox(grid, { x: 5, y: 0, z: 0 }, { x: 9, y: 9, z: 0 }, OTHER_COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, new Palette()), 1);

    // Each half keeps its 5 outer faces; the face between the two halves is hidden.
    expect(mesh.quadCount).toBe(10);
    const front = quadsOf(mesh).filter((quad) => quad.normal[2] === 1);
    expect(front).toHaveLength(2);
    expect(front.map((quad) => [quad.min[0], quad.max[0]]).sort()).toEqual([
      [0, 5],
      [5, 10],
    ]);
  });

  test('vertex colors are the linear value of the palette color', () => {
    const palette = new Palette();
    palette.setColor(COLOR, { r: 255, g: 128, b: 0, a: 255 });
    const grid = new VoxelGrid({ x: 4, y: 4, z: 4 });
    grid.setVoxel(0, 0, 0, COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, palette), 1);

    for (let vertex = 0; vertex < mesh.colors.length / 3; vertex += 1) {
      expect(mesh.colors[vertex * 3]).toBeCloseTo(1, 5);
      // sRGB 128 / 255 is 0.2158 once linear.
      expect(mesh.colors[vertex * 3 + 1]).toBeCloseTo(0.2158, 3);
      expect(mesh.colors[vertex * 3 + 2]).toBe(0);
    }
  });
});

describe('build steps', () => {
  test('each step with voxels has its own mesh, sorted by step', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    grid.setVoxel(8, 0, 0, COLOR, 5);
    grid.setVoxel(0, 0, 0, COLOR, 2);

    const meshes = meshSteps(grid, new Palette());

    expect(meshes.map((mesh) => mesh.step)).toEqual([2, 5]);
  });

  test('faces of two steps are not merged', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    fillBox(grid, { x: 0, y: 0, z: 0 }, { x: 4, y: 9, z: 0 }, COLOR, 1);
    fillBox(grid, { x: 5, y: 0, z: 0 }, { x: 9, y: 9, z: 0 }, COLOR, 2);

    const meshes = meshSteps(grid, new Palette());

    const front = quadsOf(meshOfStep(meshes, 1)).filter((quad) => quad.normal[2] === 1);
    expect(front).toEqual([{ normal: [0, 0, 1], min: [0, 0, 1], max: [5, 10, 1] }]);
  });

  test('the face between two steps is kept on the lower step only', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    grid.setVoxel(0, 0, 0, COLOR, 1);
    grid.setVoxel(1, 0, 0, COLOR, 2);

    const meshes = meshSteps(grid, new Palette());

    // Step 1 is closed on its own: its face toward the step 2 voxel is kept.
    expect(meshOfStep(meshes, 1).quadCount).toBe(6);
    expect(areaToward(meshOfStep(meshes, 1), [1, 0, 0])).toBe(1);
    // Step 2 is only shown with step 1: its face toward the step 1 voxel is hidden.
    expect(meshOfStep(meshes, 2).quadCount).toBe(5);
    expect(areaToward(meshOfStep(meshes, 2), [-1, 0, 0])).toBe(0);
  });

  test('a later step on top does not cut the rectangle below', () => {
    const grid = new VoxelGrid({ x: 16, y: 16, z: 16 });
    fillBox(grid, { x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 5 }, COLOR, 1);
    grid.setVoxel(2, 1, 2, COLOR, 2);

    const meshes = meshSteps(grid, new Palette());

    expect(meshOfStep(meshes, 1).quadCount).toBe(6);
    expect(meshOfStep(meshes, 2).quadCount).toBe(5);
  });
});

describe('vertex data', () => {
  test('triangles are counter-clockwise seen from outside', () => {
    const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
    fillBox(grid, { x: 1, y: 2, z: 3 }, { x: 2, y: 4, z: 6 }, COLOR, 1);

    const mesh = meshOfStep(meshSteps(grid, new Palette()), 1);

    const point = (vertex: number): number[] =>
      Array.from(mesh.positions.subarray(vertex * 3, vertex * 3 + 3));
    for (let triangle = 0; triangle < mesh.indices.length; triangle += 3) {
      const first = mesh.indices[triangle] ?? 0;
      const a = point(first);
      const b = point(mesh.indices[triangle + 1] ?? 0);
      const c = point(mesh.indices[triangle + 2] ?? 0);
      const ab = [0, 1, 2].map((axis) => (b[axis] ?? 0) - (a[axis] ?? 0));
      const ac = [0, 1, 2].map((axis) => (c[axis] ?? 0) - (a[axis] ?? 0));
      const cross = [
        (ab[1] ?? 0) * (ac[2] ?? 0) - (ab[2] ?? 0) * (ac[1] ?? 0),
        (ab[2] ?? 0) * (ac[0] ?? 0) - (ab[0] ?? 0) * (ac[2] ?? 0),
        (ab[0] ?? 0) * (ac[1] ?? 0) - (ab[1] ?? 0) * (ac[0] ?? 0),
      ];
      const normal = Array.from(mesh.normals.subarray(first * 3, first * 3 + 3));
      const dot = cross.reduce(
        (sum, value, axis) => sum + value * (normal[axis] ?? 0),
        0,
      );
      expect(dot).toBeGreaterThan(0);
    }
  });

  test('the grid and its modified flags are left untouched', () => {
    const grid = new VoxelGrid({ x: 8, y: 8, z: 8 });
    grid.setVoxel(1, 1, 1, COLOR, 1);
    const dirtyBefore = grid.listDirtyChunks();

    meshSteps(grid, new Palette());

    expect(grid.listDirtyChunks()).toEqual(dirtyBefore);
    expect(grid.voxelCount).toBe(1);
  });
});
