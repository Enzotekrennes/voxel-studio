/**
 * Hover cursor of the editing view: a translucent voxel previewing a color, surrounded by
 * a double outline readable on any voxel color, drawn around one grid cell. A voxel about
 * to be removed is shaded dark and outlined in the delete color.
 * Exposes `createVoxelCursor`, the `VoxelCursor` it returns and the `CursorAppearance`
 * that describes what to show. It only draws: which cell and which look a tool wants is
 * decided by the editing feature.
 */
import {
  BoxGeometry,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
} from 'three';

import type { RgbaColor, Vec3 } from '../scene';

import {
  CURSOR_DELETE_SHADE_OPACITY,
  CURSOR_FILL_OPACITY,
  CURSOR_FILL_SCALE,
  CURSOR_INNER_OUTLINE_SCALE,
  CURSOR_OUTER_OUTLINE_SCALE,
} from './render-config';
import type { SceneColors } from './scene-colors';

/** What the hover cursor shows. */
export interface CursorAppearance {
  /** Grid cell the cursor surrounds; it may be an empty cell. */
  readonly cell: Vec3;
  /**
   * Color of the translucent voxel previewed in the cell (alpha ignored), or `null` to
   * show the outline alone. Ignored with the `delete` outline, which shades the cell.
   */
  readonly fill: RgbaColor | null;
  /**
   * `default`: double light and dark outline. `delete`: the inner line takes the delete
   * color and the cell is shaded dark, to mark a voxel about to be removed in a way that
   * reads on any voxel color, red included.
   */
  readonly outline: 'default' | 'delete';
}

/** The hover cursor as an object of the rendered scene. */
export interface VoxelCursor {
  /** Object to add to the rendered scene; hidden until `show` is called. */
  readonly object: Group;
  /**
   * Places the cursor on a cell with the given look and makes it visible.
   *
   * @param appearance - Cell and look to show.
   */
  show(appearance: CursorAppearance): void;
  /** Hides the cursor. */
  hide(): void;
  /** Releases the GPU resources of the cursor (geometries and materials). */
  dispose(): void;
}

const CHANNEL_MAX = 255;

// Drawn after the opaque voxels and the flat table layers (render orders 1 to 4 in
// `stage.ts`), so the translucent preview blends over all of them and the outlines, which
// ignore depth, are not painted over.
const RENDER_ORDER_CURSOR = 5;

/**
 * Builds the hover cursor.
 *
 * @param colors - Scene colors read from the design tokens; the cursor colors are used.
 * @returns The cursor, hidden.
 */
export function createVoxelCursor(colors: SceneColors): VoxelCursor {
  const box = new BoxGeometry(1, 1, 1);
  const edges = new EdgesGeometry(box);

  const fillMaterial = new MeshBasicMaterial({
    transparent: true,
    opacity: CURSOR_FILL_OPACITY,
    depthWrite: false,
  });
  const fill = new Mesh(box, fillMaterial);
  fill.scale.setScalar(CURSOR_FILL_SCALE);

  // The outlines ignore depth: around a voxel embedded in a wall or a floor, the whole box
  // stays readable instead of the one face that sticks out.
  const innerMaterial = new LineBasicMaterial({
    color: colors.cursorInner,
    depthTest: false,
  });
  const innerOutline = new LineSegments(edges, innerMaterial);
  innerOutline.scale.setScalar(CURSOR_INNER_OUTLINE_SCALE);

  const outerMaterial = new LineBasicMaterial({
    color: colors.cursorOuter,
    depthTest: false,
  });
  const outerOutline = new LineSegments(edges, outerMaterial);
  outerOutline.scale.setScalar(CURSOR_OUTER_OUTLINE_SCALE);

  const object = new Group();
  object.add(fill, innerOutline, outerOutline);
  for (const child of object.children) child.renderOrder = RENDER_ORDER_CURSOR;
  object.visible = false;

  const defaultInner = new Color(colors.cursorInner);
  const deleteInner = new Color(colors.cursorDelete);
  const deleteShade = new Color(colors.cursorOuter);

  return {
    object,
    show({ cell, fill: fillColor, outline }) {
      // The unit box is centered on its origin; a cell spans from its position to +1.
      object.position.set(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
      const deleting = outline === 'delete';
      fill.visible = deleting || fillColor !== null;
      fillMaterial.opacity = deleting ? CURSOR_DELETE_SHADE_OPACITY : CURSOR_FILL_OPACITY;
      if (deleting) {
        fillMaterial.color.copy(deleteShade);
      } else if (fillColor !== null) {
        fillMaterial.color.setRGB(
          fillColor.r / CHANNEL_MAX,
          fillColor.g / CHANNEL_MAX,
          fillColor.b / CHANNEL_MAX,
          SRGBColorSpace,
        );
      }
      innerMaterial.color.copy(deleting ? deleteInner : defaultInner);
      object.visible = true;
    },
    hide() {
      object.visible = false;
    },
    dispose() {
      box.dispose();
      edges.dispose();
      fillMaterial.dispose();
      innerMaterial.dispose();
      outerMaterial.dispose();
    },
  };
}
