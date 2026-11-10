/**
 * Unit tests of the scene color reader: tokens are read from the computed style and a
 * missing or malformed token is reported with its name.
 */
import { expect, test } from 'vitest';

import { readSceneColors } from './scene-colors';

const TOKENS: Readonly<Record<string, string>> = {
  '--scene-backdrop-center': '#2b2724',
  '--scene-backdrop-edge': '#161412',
  '--scene-table': '#cdba9c',
  '--scene-table-footprint': '#c2ad8d',
  '--scene-grid-minor': '#3a2e20',
  '--scene-grid-major': '#2a2016',
  '--scene-axis-x': '#d9534b',
  '--scene-axis-y': '#4fa65a',
  '--scene-axis-z': '#4a86d9',
  '--scene-light-key': '#fff4e6',
  '--scene-light-sky': '#e8eef5',
  '--scene-light-ground': '#7a6650',
  '--scene-cursor-inner': '#ffffff',
  '--scene-cursor-outer': '#111111',
  '--scene-cursor-delete': '#f27a72',
};

/**
 * Creates an element that declares the given custom properties inline.
 *
 * @param tokens - Custom property values by name.
 * @returns The element, attached to the document so its style is computed.
 */
function elementWithTokens(tokens: Readonly<Record<string, string>>): HTMLElement {
  const element = document.createElement('div');
  for (const [name, value] of Object.entries(tokens)) {
    element.style.setProperty(name, value);
  }
  document.body.append(element);
  return element;
}

test('reads every scene color from the tokens, ignoring surrounding spaces', () => {
  const colors = readSceneColors(
    elementWithTokens({ ...TOKENS, '--scene-table': '  #cdba9c ' }),
  );

  expect(colors.table).toBe('#cdba9c');
  expect(colors.backdropCenter).toBe('#2b2724');
  expect(colors.axisY).toBe('#4fa65a');
  expect(colors.lightGround).toBe('#7a6650');
  expect(colors.cursorDelete).toBe('#f27a72');
});

test('expands the short notation produced by the stylesheet minifier', () => {
  const colors = readSceneColors(
    elementWithTokens({
      ...TOKENS,
      '--scene-cursor-inner': '#fff',
      '--scene-cursor-outer': '#1A2',
    }),
  );

  expect(colors.cursorInner).toBe('#ffffff');
  expect(colors.cursorOuter).toBe('#11AA22');
});

test('names the token when it is missing', () => {
  const incomplete = Object.fromEntries(
    Object.entries(TOKENS).filter(([name]) => name !== '--scene-grid-major'),
  );

  expect(() => readSceneColors(elementWithTokens(incomplete))).toThrow(
    /--scene-grid-major is "".*tokens\.css/,
  );
});

test('rejects a token that is not a #rrggbb color', () => {
  const element = elementWithTokens({ ...TOKENS, '--scene-axis-x': 'red' });

  expect(() => readSceneColors(element)).toThrow(/--scene-axis-x is "red"/);
});
