/**
 * Mirror planes of the editing view: one translucent sheet per axis, standing at the
 * center of the grid, shown while the symmetry of that axis is on so the user sees where
 * edits are mirrored.
 * Exposes `createSymmetryPlanes`, the `SymmetryPlanes` it returns and the
 * `SymmetryPlaneAxes` that says which ones to show. It only draws: the symmetry setting
 * and the mirrored edits belong to the editing feature.
 */
import {
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
} from 'three';

import type { Vec3 } from '../scene';

import { SYMMETRY_PLANE_EDGE_OPACITY, SYMMETRY_PLANE_OPACITY } from './render-config';
import type { SceneColors } from './scene-colors';

/** Which mirror planes are shown: one flag per axis the plane is perpendicular to. */
export type SymmetryPlaneAxes = Readonly<Record<'x' | 'y' | 'z', boolean>>;

/** The mirror planes as an object of the rendered scene. */
export interface SymmetryPlanes {
  /** Object to add to the rendered scene; every plane is hidden until `show` is called. */
  readonly object: Group;
  /**
   * Shows the planes of the given axes and hides the others.
   *
   * @param axes - Axes whose plane is visible.
   */
  show(axes: SymmetryPlaneAxes): void;
  /** Releases the GPU resources of the planes (geometries and materials). */
  dispose(): void;
}

// Drawn with the hover cursor, after the opaque voxels and the flat table layers (render
// orders 1 to 4 in `stage.ts`), so the translucent sheets blend over them.
const RENDER_ORDER_SYMMETRY_PLANE = 5;

const QUARTER_TURN = Math.PI / 2;

/**
 * Builds the three mirror planes of a grid, each tinted with the color of its axis.
 *
 * @param size - Scene size in voxels; y is the height.
 * @param colors - Scene colors read from the design tokens; the axis colors are used.
 * @returns The planes, all hidden. Each one spans the whole grid and cuts it in two
 *   halves on its axis.
 */
export function createSymmetryPlanes(size: Vec3, colors: SceneColors): SymmetryPlanes {
  const object = new Group();
  const disposables: { dispose(): void }[] = [];

  /** Builds the sheet and the border of one plane; a `PlaneGeometry` faces +z. */
  const createPlane = (
    width: number,
    height: number,
    color: string,
    orient: (plane: Group) => void,
  ): Group => {
    const geometry = new PlaneGeometry(width, height);
    const edges = new EdgesGeometry(geometry);
    const sheetMaterial = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: SYMMETRY_PLANE_OPACITY,
      side: DoubleSide,
      depthWrite: false,
    });
    const edgeMaterial = new LineBasicMaterial({
      color,
      transparent: true,
      opacity: SYMMETRY_PLANE_EDGE_OPACITY,
    });
    disposables.push(geometry, edges, sheetMaterial, edgeMaterial);

    const plane = new Group();
    plane.add(new Mesh(geometry, sheetMaterial), new LineSegments(edges, edgeMaterial));
    for (const child of plane.children) child.renderOrder = RENDER_ORDER_SYMMETRY_PLANE;
    plane.position.set(size.x / 2, size.y / 2, size.z / 2);
    orient(plane);
    plane.visible = false;
    object.add(plane);
    return plane;
  };

  const planes = {
    x: createPlane(size.z, size.y, colors.axisX, (plane) => {
      plane.rotation.y = QUARTER_TURN;
    }),
    y: createPlane(size.x, size.z, colors.axisY, (plane) => {
      plane.rotation.x = QUARTER_TURN;
    }),
    z: createPlane(size.x, size.y, colors.axisZ, () => undefined),
  };

  return {
    object,
    show(axes) {
      planes.x.visible = axes.x;
      planes.y.visible = axes.y;
      planes.z.visible = axes.z;
    },
    dispose() {
      for (const disposable of disposables) disposable.dispose();
    },
  };
}
