/**
 * Unit tests of the render layers: an object and its children move to one layer, and a
 * camera draws the layers it is shown and no other.
 */
import { Group, Mesh, PerspectiveCamera } from 'three';
import { expect, test } from 'vitest';

import {
  GUIDE_LAYER,
  MODEL_LAYER,
  OVERLAY_LAYER,
  setLayer,
  showLayers,
} from './render-layers';

/**
 * Tells which of the three layers a camera draws.
 *
 * @param camera - Camera under test.
 * @returns The layers an object must be on, one of them at least, to be drawn.
 */
function layersDrawnBy(camera: PerspectiveCamera): number[] {
  return [MODEL_LAYER, GUIDE_LAYER, OVERLAY_LAYER].filter((layer) => {
    const probe = new Mesh();
    probe.layers.set(layer);
    return probe.layers.test(camera.layers);
  });
}

test('the three layers are distinct, and the model is on the default layer of Three.js', () => {
  expect(new Set([MODEL_LAYER, GUIDE_LAYER, OVERLAY_LAYER]).size).toBe(3);
  expect(new Mesh().layers.isEnabled(MODEL_LAYER)).toBe(true);
});

test('setLayer moves an object and everything under it to one layer only', () => {
  const root = new Group();
  const child = new Mesh();
  const grandchild = new Mesh();
  child.add(grandchild);
  root.add(child);

  setLayer(root, OVERLAY_LAYER);

  for (const object of [root, child, grandchild]) {
    expect(object.layers.isEnabled(OVERLAY_LAYER)).toBe(true);
    expect(object.layers.isEnabled(MODEL_LAYER)).toBe(false);
    expect(object.layers.isEnabled(GUIDE_LAYER)).toBe(false);
  }
});

test('showLayers makes a camera draw the given layers and no other', () => {
  const camera = new PerspectiveCamera();
  expect(layersDrawnBy(camera)).toEqual([MODEL_LAYER]);

  showLayers(camera, [MODEL_LAYER, GUIDE_LAYER, OVERLAY_LAYER]);
  expect(layersDrawnBy(camera)).toEqual([MODEL_LAYER, GUIDE_LAYER, OVERLAY_LAYER]);

  showLayers(camera, [OVERLAY_LAYER]);
  expect(layersDrawnBy(camera)).toEqual([OVERLAY_LAYER]);

  showLayers(camera, []);
  expect(layersDrawnBy(camera)).toEqual([]);
});
