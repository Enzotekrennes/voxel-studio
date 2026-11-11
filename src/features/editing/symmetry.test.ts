/**
 * Unit tests of the mirror symmetry: the image of a cell on each axis, every combination
 * of axes, and cells standing on a mirror plane, which are their own image.
 */
import { describe, expect, test } from 'vitest';

import { NO_SYMMETRY, mirrorCell, mirrorCells, symmetryImages } from './symmetry';

const SIZE = { x: 16, y: 8, z: 10 };
const CELL = { x: 2, y: 1, z: 3 };

describe('mirror images of a cell', () => {
  test('without symmetry a cell has no image but itself', () => {
    expect(mirrorCells(SIZE, CELL, NO_SYMMETRY)).toEqual([CELL]);
  });

  test.each([
    ['x', { x: 13, y: 1, z: 3 }],
    ['y', { x: 2, y: 6, z: 3 }],
    ['z', { x: 2, y: 1, z: 6 }],
  ] as const)('the %s axis mirrors across the center of the grid', (axis, image) => {
    const cells = mirrorCells(SIZE, CELL, { ...NO_SYMMETRY, [axis]: true });

    expect(cells).toEqual([CELL, image]);
  });

  test('two axes give the cell, one image per axis and the image on both', () => {
    const cells = mirrorCells(SIZE, CELL, { x: true, y: false, z: true });

    expect(cells).toHaveLength(4);
    expect(cells[0]).toEqual(CELL);
    expect(cells).toEqual(
      expect.arrayContaining([
        { x: 13, y: 1, z: 3 },
        { x: 2, y: 1, z: 6 },
        { x: 13, y: 1, z: 6 },
      ]),
    );
  });

  test('three axes give the eight corners of a mirrored block', () => {
    const cells = mirrorCells(SIZE, CELL, { x: true, y: true, z: true });

    expect(cells).toHaveLength(8);
    expect(
      new Set(cells.map(({ x, y, z }) => `${String(x)},${String(y)},${String(z)}`)),
    ).toEqual(
      new Set([
        '2,1,3',
        '13,1,3',
        '2,6,3',
        '13,6,3',
        '2,1,6',
        '13,1,6',
        '2,6,6',
        '13,6,6',
      ]),
    );
  });

  test('a cell on the mirror plane of an odd-sized axis is listed once', () => {
    const oddSize = { x: 15, y: 8, z: 9 };

    expect(
      mirrorCells(oddSize, { x: 7, y: 1, z: 3 }, { ...NO_SYMMETRY, x: true }),
    ).toEqual([{ x: 7, y: 1, z: 3 }]);
    // On the x plane only: the z mirror still gives one image, not three.
    expect(
      mirrorCells(oddSize, { x: 7, y: 1, z: 3 }, { x: true, y: false, z: true }),
    ).toEqual([
      { x: 7, y: 1, z: 3 },
      { x: 7, y: 1, z: 5 },
    ]);
    // On both planes at once.
    expect(
      mirrorCells(oddSize, { x: 7, y: 1, z: 4 }, { x: true, y: false, z: true }),
    ).toEqual([{ x: 7, y: 1, z: 4 }]);
  });
});

describe('building blocks', () => {
  test('the images of a setting start with the original', () => {
    expect(symmetryImages(NO_SYMMETRY)).toEqual([NO_SYMMETRY]);

    const images = symmetryImages({ x: true, y: true, z: false });
    expect(images).toHaveLength(4);
    expect(images[0]).toEqual(NO_SYMMETRY);
    expect(images).toEqual(
      expect.arrayContaining([
        { x: true, y: false, z: false },
        { x: false, y: true, z: false },
        { x: true, y: true, z: false },
      ]),
    );
  });

  test('mirroring a cell twice on the same axes gives it back', () => {
    const flipped = { x: true, y: true, z: true };

    expect(mirrorCell(SIZE, mirrorCell(SIZE, CELL, flipped), flipped)).toEqual(CELL);
  });
});
