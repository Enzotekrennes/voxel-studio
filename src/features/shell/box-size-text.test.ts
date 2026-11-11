/**
 * Unit tests of the texts of the Box tool: the dimensions of the box being dragged, the
 * warning of a box too large to be created, and the message shown once it is released.
 */
import { describe, expect, test } from 'vitest';

import { MAX_BOX_VOXELS, type BoxPlan } from '../editing';

import { boxLimitMessage, boxRefusedMessage, formatBoxSize } from './box-size-text';

/** A block of 61 × 71 × 61 cells: 264 191, just above the limit of 262 144. */
const TOO_LARGE: BoxPlan = {
  region: { min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 70, z: 60 } },
  mirrors: [],
  size: { x: 61, y: 71, z: 61 },
  cellCount: 264_191,
  exceedsLimit: true,
};

/** The largest block that can be created: 64³ cells, exactly the limit. */
const AT_LIMIT: BoxPlan = {
  region: { min: { x: 0, y: 0, z: 0 }, max: { x: 63, y: 63, z: 63 } },
  mirrors: [],
  size: { x: 64, y: 64, z: 64 },
  cellCount: MAX_BOX_VOXELS,
  exceedsLimit: false,
};

describe('formatBoxSize', () => {
  test('writes width, height and depth separated by multiplication signs', () => {
    expect(formatBoxSize({ x: 61, y: 71, z: 61 })).toBe('61 × 71 × 61');
  });
});

describe('boxLimitMessage', () => {
  test('says nothing while the box can be created', () => {
    expect(boxLimitMessage(AT_LIMIT)).toBeNull();
  });

  test('gives the number of voxels and the limit, and says nothing will be created', () => {
    expect(boxLimitMessage(TOO_LARGE)).toMatch(
      /^Boîte trop grande : 264\s191 voxels, 262\s144 au maximum\. Rien ne sera créé\.$/,
    );
  });
});

describe('boxRefusedMessage', () => {
  test('gives the number of voxels and the limit, and says nothing was created', () => {
    expect(boxRefusedMessage(TOO_LARGE)).toMatch(
      /^Boîte trop grande : 264\s191 voxels, 262\s144 au maximum\. Rien n'a été créé\.$/,
    );
  });
});
