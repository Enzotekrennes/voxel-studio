/**
 * Unit tests of the validation of the `BASE_PATH` build variable: accepted values, the
 * default, and the values that must stop the build with a message that says what to fix.
 */
import { describe, expect, test } from 'vitest';

import { DEFAULT_BASE_PATH, resolveBasePath } from './base-path';

describe('resolveBasePath', () => {
  test.each([
    '/',
    '/voxel-studio/',
    '/Voxel_Studio.2/',
    '/demos/voxel-studio/',
    '/~enzo/',
  ])('accepts %j as it is', (value) => {
    expect(resolveBasePath(value)).toBe(value);
  });

  test.each([undefined, ''])(
    'falls back to the root when the variable is %j',
    (value) => {
      expect(resolveBasePath(value)).toBe('/');
      expect(DEFAULT_BASE_PATH).toBe('/');
    },
  );

  test.each([
    ['voxel-studio/', 'it must start with "/"'],
    ['./', 'it must start with "/"'],
    ['https://example.com/voxel-studio/', 'it must start with "/"'],
    ['/voxel-studio', 'it must end with "/"'],
    ['/voxel-studio/index.html', 'it must end with "/"'],
  ])('refuses %j because %s', (value, rule) => {
    expect(() => resolveBasePath(value)).toThrow(
      `Invalid BASE_PATH "${value}": ${rule}.`,
    );
  });

  test.each([
    '//',
    '//example.com/',
    '/voxel//studio/',
    '/voxel studio/',
    '/voxel-studio/?v=2/',
    '/voxel-studio/#top/',
    '/voxel\\studio/',
    '/../',
    '/voxel-studio/./',
    '/é/',
  ])('refuses %j, which is not made of plain path segments', (value) => {
    expect(() => resolveBasePath(value)).toThrow(
      `Invalid BASE_PATH "${value}": it must hold, between the slashes, non-empty names`,
    );
  });

  test('says where to fix the value and gives valid examples', () => {
    expect(() => resolveBasePath('voxel-studio')).toThrow(
      'Examples: "/" or "/voxel-studio/". Fix the BASE_PATH environment variable or the .env file',
    );
  });

  test('explains the value Git Bash makes of a path that starts with "/"', () => {
    const rewritten = 'C:/Program Files/Git/voxel-studio/';

    expect(() => resolveBasePath(rewritten)).toThrow(
      `Invalid BASE_PATH "${rewritten}": it must start with "/".`,
    );
    expect(() => resolveBasePath(rewritten)).toThrow('MSYS_NO_PATHCONV=1');
    expect(() => resolveBasePath('voxel-studio/')).not.toThrow('MSYS_NO_PATHCONV');
  });
});
