/**
 * Layers of the rendered scene: every object belongs to the model (what a maquette is
 * made of), to the guides (footprint of the grid on the table, grid and axis lines of the
 * editing view) or to the overlays (what shows the next edit). Exposes the three layer numbers, `setLayer` and
 * `showLayers`. The engine chooses what a pass draws by showing layers to the camera;
 * see `viewport-engine.ts`.
 */
import type { Camera, Object3D } from 'three';

/**
 * Layer of the model: voxels and table. It is the default layer of every Three.js
 * object, and the only one the maquette preview and the PNG capture draw their shadows
 * and ambient occlusion on.
 */
export const MODEL_LAYER = 0;

/**
 * Layer of the guides: the darker footprint of the grid on the table, grid and axis
 * lines. Drawn in the editing view on screen only: neither in the maquette preview nor in
 * a capture, whatever the capture is rendered with.
 */
export const GUIDE_LAYER = 1;

/**
 * Layer of the editing overlays: hover cursor, tool previews and mirror planes. Drawn
 * over the model in both render modes, they never cast or receive a shadow and never
 * appear in a capture.
 */
export const OVERLAY_LAYER = 2;

/**
 * Moves an object and everything under it to one layer. Three.js does not hand the layer
 * of a parent down to its children, hence the walk.
 *
 * @param object - Root of the objects to move.
 * @param layer - Layer they belong to from now on, exclusively.
 */
export function setLayer(object: Object3D, layer: number): void {
  object.traverse((child) => {
    child.layers.set(layer);
  });
}

/**
 * Makes a camera draw the objects of the given layers, and only them, from its next
 * render on.
 *
 * @param camera - Camera to configure.
 * @param layers - Layers to draw; an empty list draws nothing.
 */
export function showLayers(camera: Camera, layers: readonly number[]): void {
  camera.layers.disableAll();
  for (const layer of layers) camera.layers.enable(layer);
}
