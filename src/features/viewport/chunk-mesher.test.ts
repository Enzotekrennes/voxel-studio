/**
 * Unit tests of the chunk mesher: number of faces produced, hidden-face rule with build
 * steps, neighbors across chunk borders, vertex attributes and ambient occlusion.
 */
import { describe, expect, test } from 'vitest';

import { Palette, VoxelGrid, type ChunkCoord } from '../scene';

import { meshChunk } from './chunk-mesher';

const ORIGIN_CHUNK: ChunkCoord = { cx: 0, cy: 0, cz: 0 };
const COLOR = 20;

/**
 * Creates an empty 64³ grid: two chunks per axis, so that chunk borders can be tested.
 *
 * @returns The grid.
 */
function createGrid(): VoxelGrid {
  return new VoxelGrid({ x: 64, y: 64, z: 64 });
}

describe('number of faces', () => {
  test('a chunk never written gives an empty mesh', () => {
    const mesh = meshChunk(createGrid(), new Palette(), ORIGIN_CHUNK);

    expect(mesh.faceCount).toBe(0);
    expect(mesh.positions).toHaveLength(0);
    expect(mesh.indices).toHaveLength(0);
  });

  test('a chunk outside the lattice gives an empty mesh', () => {
    const grid = createGrid();
    grid.setVoxel(0, 0, 0, COLOR, 1);

    expect(meshChunk(grid, new Palette(), { cx: 5, cy: 0, cz: 0 }).faceCount).toBe(0);
  });

  test('a single voxel has 6 faces', () => {
    const grid = createGrid();
    grid.setVoxel(5, 5, 5, COLOR, 1);

    const mesh = meshChunk(grid, new Palette(), ORIGIN_CHUNK);

    expect(mesh.faceCount).toBe(6);
    expect(mesh.positions).toHaveLength(6 * 4 * 3);
    expect(mesh.normals).toHaveLength(6 * 4 * 3);
    expect(mesh.colors).toHaveLength(6 * 4 * 3);
    expect(mesh.steps).toHaveLength(6 * 4);
    expect(mesh.indices).toHaveLength(6 * 6);
  });

  test('a voxel on the border of the grid keeps the faces that look outside', () => {
    const grid = createGrid();
    grid.setVoxel(0, 0, 0, COLOR, 1);

    expect(meshChunk(grid, new Palette(), ORIGIN_CHUNK).faceCount).toBe(6);
  });

  test('two adjacent voxels of the same step share no face: 10 faces', () => {
    const grid = createGrid();
    grid.setVoxel(5, 5, 5, COLOR, 1);
    grid.setVoxel(6, 5, 5, COLOR, 1);

    expect(meshChunk(grid, new Palette(), ORIGIN_CHUNK).faceCount).toBe(10);
  });

  test('two adjacent voxels of different steps keep the face of the earlier one: 11 faces', () => {
    const grid = createGrid();
    grid.setVoxel(5, 5, 5, COLOR, 1);
    grid.setVoxel(6, 5, 5, COLOR, 2);

    const mesh = meshChunk(grid, new Palette(), ORIGIN_CHUNK);

    expect(mesh.faceCount).toBe(11);
    // The face kept between them belongs to the step 1 voxel and looks toward +x.
    const stepsOfFacesAtBoundary: number[] = [];
    for (let vertex = 0; vertex < mesh.steps.length; vertex += 4) {
      const facesPlusX = mesh.normals[vertex * 3] === 1;
      const onBoundary = mesh.positions[vertex * 3] === 6;
      if (facesPlusX && onBoundary) stepsOfFacesAtBoundary.push(mesh.steps[vertex] ?? 0);
    }
    expect(stepsOfFacesAtBoundary).toEqual([1]);
  });

  test('a full 3×3×3 block only shows its 54 outer faces', () => {
    const grid = createGrid();
    for (let x = 0; x < 3; x += 1) {
      for (let y = 0; y < 3; y += 1) {
        for (let z = 0; z < 3; z += 1) grid.setVoxel(x, y, z, COLOR, 1);
      }
    }

    expect(meshChunk(grid, new Palette(), ORIGIN_CHUNK).faceCount).toBe(54);
  });
});

describe('neighbors in the adjacent chunk', () => {
  test('a same-step neighbor across the chunk border hides the shared face on both sides', () => {
    const grid = createGrid();
    grid.setVoxel(31, 5, 5, COLOR, 1);
    grid.setVoxel(32, 5, 5, COLOR, 1);
    const palette = new Palette();

    expect(meshChunk(grid, palette, ORIGIN_CHUNK).faceCount).toBe(5);
    expect(meshChunk(grid, palette, { cx: 1, cy: 0, cz: 0 }).faceCount).toBe(5);
  });

  test('a later-step neighbor across the chunk border does not hide the face', () => {
    const grid = createGrid();
    grid.setVoxel(31, 5, 5, COLOR, 1);
    grid.setVoxel(32, 5, 5, COLOR, 2);
    const palette = new Palette();

    expect(meshChunk(grid, palette, ORIGIN_CHUNK).faceCount).toBe(6);
    expect(meshChunk(grid, palette, { cx: 1, cy: 0, cz: 0 }).faceCount).toBe(5);
  });

  test('the mesh of a chunk only holds the voxels of that chunk, in scene coordinates', () => {
    const grid = createGrid();
    grid.setVoxel(40, 33, 34, COLOR, 1);

    const mesh = meshChunk(grid, new Palette(), { cx: 1, cy: 1, cz: 1 });

    expect(meshChunk(grid, new Palette(), ORIGIN_CHUNK).faceCount).toBe(0);
    expect(mesh.faceCount).toBe(6);
    const xs = mesh.positions.filter((_, index) => index % 3 === 0);
    const ys = mesh.positions.filter((_, index) => index % 3 === 1);
    const zs = mesh.positions.filter((_, index) => index % 3 === 2);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([40, 41]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([33, 34]);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([34, 35]);
  });
});

describe('vertex attributes', () => {
  test('every vertex carries the step of its voxel', () => {
    const grid = createGrid();
    grid.setVoxel(5, 5, 5, COLOR, 7);

    const mesh = meshChunk(grid, new Palette(), ORIGIN_CHUNK);

    expect(new Set(mesh.steps)).toEqual(new Set([7]));
  });

  test('an isolated voxel has the linear palette color on every vertex', () => {
    const grid = createGrid();
    const palette = new Palette();
    palette.setColor(COLOR, { r: 255, g: 0, b: 128, a: 255 });
    grid.setVoxel(5, 5, 5, COLOR, 1);

    const mesh = meshChunk(grid, palette, ORIGIN_CHUNK);

    for (let offset = 0; offset < mesh.colors.length; offset += 3) {
      expect(mesh.colors[offset]).toBeCloseTo(1, 5);
      expect(mesh.colors[offset + 1]).toBeCloseTo(0, 5);
      // sRGB 128 is about 0.2158 in linear light.
      expect(mesh.colors[offset + 2]).toBeCloseTo(0.2158, 3);
    }
  });

  test('triangles wind counter-clockwise around the outward normal', () => {
    const grid = createGrid();
    grid.setVoxel(5, 5, 5, COLOR, 1);

    const mesh = meshChunk(grid, new Palette(), ORIGIN_CHUNK);
    const point = (vertex: number): [number, number, number] => [
      mesh.positions[vertex * 3] ?? 0,
      mesh.positions[vertex * 3 + 1] ?? 0,
      mesh.positions[vertex * 3 + 2] ?? 0,
    ];

    for (let offset = 0; offset < mesh.indices.length; offset += 3) {
      const first = mesh.indices[offset] ?? 0;
      const [ax, ay, az] = point(first);
      const [bx, by, bz] = point(mesh.indices[offset + 1] ?? 0);
      const [cx, cy, cz] = point(mesh.indices[offset + 2] ?? 0);
      const cross = [
        (by - ay) * (cz - az) - (bz - az) * (cy - ay),
        (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
        (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
        // Adding 0 turns a negative zero into zero, which the comparison tells apart.
      ].map((component) => component + 0);
      expect(cross).toEqual([
        mesh.normals[first * 3],
        mesh.normals[first * 3 + 1],
        mesh.normals[first * 3 + 2],
      ]);
    }
  });
});

describe('ambient occlusion', () => {
  /**
   * Reads the red channel of the top-face vertices (normal +y) of a mesh.
   *
   * @param grid - Grid to mesh; its origin chunk is meshed with a white voxel color.
   * @returns Red channel by vertex position, keyed as `"x,z"`.
   */
  function topFaceBrightness(grid: VoxelGrid): Map<string, number> {
    const palette = new Palette();
    palette.setColor(COLOR, { r: 255, g: 255, b: 255, a: 255 });
    const mesh = meshChunk(grid, palette, ORIGIN_CHUNK);
    const brightness = new Map<string, number>();
    for (let vertex = 0; vertex < mesh.steps.length; vertex += 1) {
      const isFloorTop =
        mesh.normals[vertex * 3 + 1] === 1 && mesh.positions[vertex * 3 + 1] === 1;
      if (!isFloorTop) continue;
      const key = `${String(mesh.positions[vertex * 3])},${String(mesh.positions[vertex * 3 + 2])}`;
      brightness.set(
        key,
        Math.min(brightness.get(key) ?? 1, mesh.colors[vertex * 3] ?? 0),
      );
    }
    return brightness;
  }

  test('a voxel standing on a floor darkens the floor vertices it touches', () => {
    const grid = createGrid();
    for (let x = 0; x < 5; x += 1) {
      for (let z = 0; z < 5; z += 1) grid.setVoxel(x, 0, z, COLOR, 1);
    }
    grid.setVoxel(2, 1, 2, COLOR, 1);

    const brightness = topFaceBrightness(grid);

    // Vertices at the foot of the standing voxel are darkened, far ones are not.
    expect(brightness.get('2,2')).toBeLessThan(1);
    expect(brightness.get('3,3')).toBeLessThan(1);
    expect(brightness.get('0,0')).toBe(1);
    expect(brightness.get('5,5')).toBe(1);
  });

  test('occluders are read across chunk edges, in the diagonal chunk', () => {
    const grid = createGrid();
    // Floor voxel in the corner of the origin chunk; the occluder sits one step up and
    // across both the x and z borders, in a chunk that only shares an edge.
    grid.setVoxel(31, 0, 31, COLOR, 1);
    const before = topFaceBrightness(grid).get('32,32');
    grid.setVoxel(32, 1, 32, COLOR, 1);
    const after = topFaceBrightness(grid).get('32,32');

    expect(before).toBe(1);
    expect(after).toBeLessThan(1);
  });
});
