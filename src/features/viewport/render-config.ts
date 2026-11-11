/**
 * Numeric settings of the editing view: camera, lights, table, grid and material values
 * taken from the render direction of `docs/design.md`. Colors are not here: they are
 * design tokens, read by `scene-colors.ts`.
 */

/** Vertical field of view of the camera, in degrees: a moderate lens with little distortion. */
export const CAMERA_FOV_DEGREES = 45;

/**
 * Near clipping distance, in voxels. Half a voxel keeps the depth buffer precise on a
 * 256-voxel scene while letting the camera come close to a single voxel.
 */
export const CAMERA_NEAR = 0.5;

/** Closest orbit distance to the target, in voxels: a few voxels fill the view. */
export const CAMERA_MIN_DISTANCE = 2;

/** Initial camera distance, as a multiple of the largest scene dimension: the whole grid fits. */
export const CAMERA_START_DISTANCE_FACTOR = 1.6;

/** Farthest orbit distance, as a multiple of the largest scene dimension. */
export const CAMERA_MAX_DISTANCE_FACTOR = 5;

/** Initial horizontal angle of the camera around the scene, in degrees from the front (+z) toward +x. */
export const CAMERA_START_AZIMUTH_DEGREES = 35;

/** Initial elevation of the camera above the table, in degrees. */
export const CAMERA_START_ELEVATION_DEGREES = 30;

/**
 * Height of the orbit target, as a fraction of the scene height: models stand on the
 * table and rarely fill the grid, so the camera aims at the lower part of the volume.
 */
export const CAMERA_TARGET_HEIGHT_FACTOR = 0.25;

/**
 * Largest angle between the camera and the vertical, in degrees. Just under 90 so the
 * camera never goes below the table top.
 */
export const CAMERA_MAX_POLAR_DEGREES = 88;

/** Cap on the device pixel ratio: beyond 2 the cost grows faster than the visible gain. */
export const MAX_PIXEL_RATIO = 2;

/** Azimuth of the key light, in degrees from the front (+z) toward the left (−x). */
export const KEY_LIGHT_AZIMUTH_DEGREES = 35;

/** Elevation of the key light above the table, in degrees. */
export const KEY_LIGHT_ELEVATION_DEGREES = 50;

/** Intensity of the key (directional) light; tuned with AgX so lit faces keep their palette color. */
export const KEY_LIGHT_INTENSITY = 2.4;

/** Intensity of the hemisphere fill; keeps faces turned away from the key light readable. */
export const FILL_LIGHT_INTENSITY = 1.6;

/** Tone mapping exposure fixed by the design. */
export const TONE_MAPPING_EXPOSURE = 1;

/** Roughness of the voxels: matte, slightly satin, like painted wood. */
export const VOXEL_ROUGHNESS = 0.8;

/** Roughness of the table top: matte wood. */
export const TABLE_ROUGHNESS = 0.9;

/** Side of the table, as a multiple of the largest horizontal scene dimension: much wider than the grid. */
export const TABLE_SIZE_FACTOR = 14;

/**
 * Fraction of the table radius where it starts to fade into the backdrop; the table is
 * fully transparent at its edge, so no horizon line shows.
 */
export const TABLE_FADE_START = 0.3;

/** Opacity of the thin grid lines. */
export const GRID_MINOR_OPACITY = 0.18;

/** Opacity of the major grid lines. */
export const GRID_MAJOR_OPACITY = 0.35;

/** A major grid line is drawn every this many cells. */
export const GRID_MAJOR_INTERVAL = 8;

/** Opacity of the axis lines at the grid origin: muted, they must not compete with the voxels. */
export const AXIS_OPACITY = 0.7;

/** Side in pixels of the generated gradient textures (backdrop, table fade): smooth enough once stretched. */
export const GRADIENT_TEXTURE_SIZE = 256;

/** Opacity of the voxel previewed by the hover cursor: the design asks for the active color at 50 %. */
export const CURSOR_FILL_OPACITY = 0.5;

/**
 * Opacity of the dark shade laid over the voxel the Remove tool targets. The delete
 * outline color alone vanishes on a red voxel (1.5:1 on pure red); darkening the voxel
 * by about half brings the red line back above 4:1 on red voxels, while the dark outer
 * line (7:1 with the red one) keeps the outline readable on light voxels.
 */
export const CURSOR_DELETE_SHADE_OPACITY = 0.55;

/**
 * Edge length of the previewed voxel, in voxels. Slightly more than 1 so that, when it
 * covers an existing voxel (Paint), its faces do not flicker against the voxel's own.
 */
export const CURSOR_FILL_SCALE = 1.01;

/** Edge length of the inner outline of the hover cursor, in voxels: just outside the preview. */
export const CURSOR_INNER_OUTLINE_SCALE = 1.02;

/**
 * Edge length of the outer outline of the hover cursor, in voxels: far enough from the
 * inner one for the two lines to read as a double outline at usual zoom levels.
 */
export const CURSOR_OUTER_OUTLINE_SCALE = 1.08;

/**
 * Opacity of the sheet of a mirror plane: a tint that shows where the plane cuts the
 * model without hiding the voxels behind it, even with the three planes on. Checked on
 * screen: at 0.12 the full-height sheet visibly shifted the color of the light table and
 * of the voxels seen through it (pink cast with the X plane), which defeats judging
 * colors; at 0.06 the sheet still reads as a surface and its border carries the position.
 */
export const SYMMETRY_PLANE_OPACITY = 0.06;

/** Opacity of the border of a mirror plane: marks its extent where the sheet is faint. */
export const SYMMETRY_PLANE_EDGE_OPACITY = 0.6;

/**
 * Brightness kept by a vertex in the deepest corner (ambient occlusion). The design asks
 * for a light occlusion in the editing view, so the darkest corner keeps 70 % of the
 * color; the levels in between are evenly spaced up to 100 %.
 */
export const AMBIENT_OCCLUSION_DARKEST_BRIGHTNESS = 0.7;

/**
 * Angle of one keyboard orbit step, in degrees: six presses make a quarter turn, fine
 * enough to frame a model and quick enough to go around it.
 */
export const KEYBOARD_ORBIT_STEP_DEGREES = 15;

/** Distance ratio of one keyboard zoom step: close to one notch of a mouse wheel. */
export const KEYBOARD_ZOOM_STEP_FACTOR = 1.2;

/**
 * Length of one keyboard pan step, as a fraction of the distance between the camera and
 * its target: the model slides by the same amount on screen at any zoom level.
 */
export const KEYBOARD_PAN_STEP_FACTOR = 0.05;
