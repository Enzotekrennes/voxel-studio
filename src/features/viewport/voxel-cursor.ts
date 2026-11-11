/**
 * Hover cursor of the editing view: a translucent voxel previewing a color, surrounded by
 * a double outline readable on any voxel color, drawn around one grid cell or around a
 * block of cells (box being dragged), and repeated on the mirror images of that cell or
 * block. A voxel about to be removed is shaded dark and outlined in the delete color.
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
  type Object3D,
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
  /**
   * Grid cell the cursor surrounds; it may be an empty cell. With `size`, the cell of the
   * block that has the smallest position on each axis.
   */
  readonly cell: Vec3;
  /**
   * Number of cells the cursor spans on each axis from `cell`, each at least 1, to
   * surround a block of cells. One cell when omitted.
   */
  readonly size?: Vec3;
  /**
   * Mirror images drawn with the same size and look: for each, the cell with the
   * smallest position on each axis. At most `MAX_CURSOR_MIRRORS`; none when omitted.
   */
  readonly mirrors?: readonly Vec3[];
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

/**
 * Largest number of mirror images the cursor draws: with the three mirror axes on, a cell
 * has 2³ − 1 = 7 images.
 */
export const MAX_CURSOR_MIRRORS = 7;

const UNIT_SIZE: Vec3 = Object.freeze({ x: 1, y: 1, z: 1 });

// Drawn after the opaque voxels and the flat table layers (render orders 1 to 4 in
// `stage.ts`), so the translucent preview blends over all of them.
const RENDER_ORDER_CURSOR = 5;

// The outlines come last, after the previews and the mirror planes (order 5), so nothing
// is painted over them. They must also be drawn in the transparent pass: a line that
// ignores depth writes no depth either, so in the opaque pass it was drawn before the
// table layers, which then covered it wherever the cursor stood over the table.
const RENDER_ORDER_CURSOR_OUTLINE = 6;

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

  // The outlines ignore depth: around a voxel embedded in a wall or a floor, the whole box
  // stays readable instead of the one face that sticks out.
  const innerMaterial = new LineBasicMaterial({
    color: colors.cursorInner,
    depthTest: false,
    transparent: true,
  });
  const innerOutline = new LineSegments(edges, innerMaterial);

  const outerMaterial = new LineBasicMaterial({
    color: colors.cursorOuter,
    depthTest: false,
    transparent: true,
  });
  const outerOutline = new LineSegments(edges, outerMaterial);

  // The mirror images share the geometries and the materials of the cursor: same look.
  const mirrors = Array.from({ length: MAX_CURSOR_MIRRORS }, () => {
    const mirror = new Group();
    mirror.add(
      new Mesh(box, fillMaterial),
      new LineSegments(edges, innerMaterial),
      new LineSegments(edges, outerMaterial),
    );
    mirror.visible = false;
    return mirror;
  });

  const object = new Group();
  object.add(fill, innerOutline, outerOutline, ...mirrors);
  object.traverse((child) => {
    child.renderOrder =
      child instanceof LineSegments ? RENDER_ORDER_CURSOR_OUTLINE : RENDER_ORDER_CURSOR;
  });
  object.visible = false;

  /**
   * Sizes the three parts of one box (preview, inner outline, outer outline) for a block
   * of cells: the margins around the block stay those of a single cell.
   */
  const sizeBox = (parts: readonly Object3D[], size: Vec3): void => {
    const margins = [
      CURSOR_FILL_SCALE,
      CURSOR_INNER_OUTLINE_SCALE,
      CURSOR_OUTER_OUTLINE_SCALE,
    ];
    parts.forEach((part, index) => {
      const margin = (margins[index] ?? 1) - 1;
      part.scale.set(size.x + margin, size.y + margin, size.z + margin);
    });
  };
  sizeBox([fill, innerOutline, outerOutline], UNIT_SIZE);

  const defaultInner = new Color(colors.cursorInner);
  const deleteInner = new Color(colors.cursorDelete);
  const deleteShade = new Color(colors.cursorOuter);

  return {
    object,
    show({
      cell,
      size = UNIT_SIZE,
      mirrors: mirrorCells = [],
      fill: fillColor,
      outline,
    }) {
      // The unit box is centered on its origin; a cell spans from its position to +1.
      object.position.set(cell.x + size.x / 2, cell.y + size.y / 2, cell.z + size.z / 2);
      sizeBox([fill, innerOutline, outerOutline], size);
      const deleting = outline === 'delete';
      fill.visible = deleting || fillColor !== null;
      mirrors.forEach((mirror, index) => {
        const mirrorCell = mirrorCells[index];
        mirror.visible = mirrorCell !== undefined;
        if (mirrorCell === undefined) return;
        // Children of the cursor: placed relative to the block it surrounds.
        mirror.position.set(
          mirrorCell.x - cell.x,
          mirrorCell.y - cell.y,
          mirrorCell.z - cell.z,
        );
        sizeBox(mirror.children, size);
        const [mirrorFill] = mirror.children;
        if (mirrorFill !== undefined) mirrorFill.visible = fill.visible;
      });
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
