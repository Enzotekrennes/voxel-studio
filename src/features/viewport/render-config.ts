/**
 * Numeric settings of the viewport: camera, lights, table, grid and material values of
 * the editing view, then the soft shadows, the screen-space ambient occlusion, the bevel
 * and the PNG capture of the maquette preview, all taken from the render direction of
 * `docs/design.md`. Colors are not here: they are design tokens, read by
 * `scene-colors.ts`.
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

/**
 * Side of the table, as a multiple of the largest horizontal scene dimension: much wider
 * than the grid, yet small enough for its faded edge to show in the view, so the model
 * stands on a pool of light wood against the dark backdrop, as in the Blender render.
 * Tuned by eye (T16): at 14 the table filled the whole view and its far fade collapsed
 * into a sharp horizon line from a low camera.
 */
export const TABLE_SIZE_FACTOR = 6;

/**
 * Fraction of the table radius where it starts to fade into the backdrop; the table is
 * fully transparent at its edge, so no horizon line shows. With the table size above,
 * 0.3 keeps the table opaque under the whole grid (0.9 of the largest dimension from its
 * center) and leaves the rest of the radius to a gentle fade.
 */
export const TABLE_FADE_START = 0.3;

/**
 * Number of steps of the smoothstep curve along which the table fades out, drawn as the
 * stops of a gradient: the canvas blends linearly between them, and 8 already makes the
 * curve indistinguishable from a smooth one.
 */
export const TABLE_FADE_STOP_COUNT = 8;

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

// ---------------------------------------------------------------------------
// Maquette preview. Starting values from the design, tuned by eye in T16 against the
// Blender render of the demo scene (light wood table, warm dark backdrop, soft shadow).
// ---------------------------------------------------------------------------

/**
 * Number of samples per pixel of the preview image: smooths the edges of the voxels
 * (multisampling). 4 is what every WebGL 2 implementation provides for common formats;
 * the renderer lowers it by itself where the graphics card offers less.
 */
export const MAQUETTE_SAMPLES = 4;

/**
 * Intensity of the key light in the maquette preview, higher than in the editing view
 * (2.4). With the fill lowered below, lit faces and the table come out brighter, closer
 * to the Blender render, while the shadow and the faces turned away from the light
 * deepen: the cast shadow reads at a glance. Above about 3.5, white voxels clip.
 */
export const MAQUETTE_KEY_LIGHT_INTENSITY = 3.4;

/**
 * Intensity of the hemisphere fill in the maquette preview, lower than in the editing
 * view (1.6): it sets how dark the shadows get; see the key light above.
 */
export const MAQUETTE_FILL_LIGHT_INTENSITY = 1.3;

/** Side of the shadow map of the key light, in texels: the design asks for 2048. */
export const SHADOW_MAP_SIZE = 2048;

/**
 * Radius of the soft shadow filter, in texels of the shadow map: the width of the blurred
 * edge of a shadow. The design started at about 4, which left the edges of the shadows
 * almost sharp on small scenes; 6 softens them (about 0.2 voxel on a 48-voxel scene,
 * 0.4 on a 128-voxel one) before the 5 samples of the filter turn into visible grain.
 * Those widths are for a model that fills its grid: a smaller model gets smaller texels,
 * hence a thinner edge (see `SHADOW_MAX_ZOOM`).
 */
export const SHADOW_RADIUS = 6;

/**
 * Largest factor by which the shadow map zooms in on a model smaller than its grid, a
 * power of two. Spread over a whole 256-voxel grid, a texel is a fifth of a voxel: the
 * soft edge of the shadow of a small model, 6 texels of radius, was wider than a voxel
 * and showed the dither of the filter as soon as the camera came close. 64 is what a
 * single voxel on the largest grid can use, the margin below included: the cap is never
 * the limit in practice, it bounds the computation.
 */
export const SHADOW_MAX_ZOOM = 64;

/**
 * Share of the key light a shadow removes, 0 (no shadow) to 1. The hemisphere fill still
 * lights the shadowed surfaces, so full strength already gives soft, readable shadows.
 */
export const SHADOW_INTENSITY = 1;

/**
 * Offset added to the depth compared with the shadow map, as a fraction of the depth
 * range of the shadow camera. The shadow map holds the faces turned away from the light,
 * which lie exactly in the plane of the lit faces next to them (the underside of a voxel
 * and the table around it): a slightly negative value settles those ties as "lit"
 * instead of leaving a speckled band along the contact.
 */
export const SHADOW_BIAS = -0.0001;

/**
 * Margin kept around the scene in the shadow camera, and around the model when the
 * shadow map zooms in on it, in voxels: the soft filter reads a few texels around each
 * point, which must stay inside the shadow map.
 */
export const SHADOW_FRUSTUM_MARGIN = 2;

/**
 * Radius of the screen-space ambient occlusion, in voxels: how far a surface looks for
 * what hides the ambient light. The design started at half a voxel, which only showed
 * as a thin line in the corners; one voxel darkens the foot of the walls, the steps of a
 * terrace and the contact with the table, while flat faces, with nothing within reach,
 * stay clean.
 */
export const SCREEN_OCCLUSION_RADIUS = 1;

/**
 * Number of depth samples of the ambient occlusion per pixel. 16 is the default of the
 * Three.js pass: fewer samples show as noise, more cost frame rate.
 */
export const SCREEN_OCCLUSION_SAMPLES = 16;

/**
 * Depth range, in voxels, within which a surface counts as an occluder: beyond it, a
 * surface seen behind another one is taken as unrelated, which keeps a voxel in the
 * foreground from darkening the table far behind it.
 */
export const SCREEN_OCCLUSION_THICKNESS = 1;

/**
 * Exponent applied to the ambient occlusion: 1 keeps the computed value, more deepens
 * the dark corners. 2 makes the occlusion read in the hollows; an unoccluded pixel
 * (value 1) stays at 1 whatever the exponent, so flat faces are not dimmed by it.
 */
export const SCREEN_OCCLUSION_CONTRAST = 2;

/** Strength of the ambient occlusion in the final image, 0 (none) to 1 (as computed). */
export const SCREEN_OCCLUSION_INTENSITY = 1;

/**
 * Radius of the blur that removes the sampling noise of the ambient occlusion, in
 * pixels. The blur stops at depth and orientation edges, so it does not bleed from one
 * voxel face onto another.
 */
export const SCREEN_OCCLUSION_DENOISE_RADIUS = 8;

/** Number of samples of that blur per pixel; 16 is the default of the Three.js pass. */
export const SCREEN_OCCLUSION_DENOISE_SAMPLES = 16;

/**
 * How much farther than the model an editing overlay (hover cursor, tool preview, mirror
 * plane) may lie and still be drawn over it in the maquette preview, in multiples of the
 * change of depth of the model from one pixel to the next. The overlays are drawn after
 * the preview, against a single depth per pixel: without a tolerance, the preview box
 * that hugs a voxel face seen at an angle is cut into stripes. 1 covers a whole pixel.
 */
export const OVERLAY_DEPTH_TOLERANCE = 1;

/**
 * Width of the bevel of a voxel, as a fraction of its edge: the band along each edge of
 * a face where the surface direction turns toward the neighboring face. The design asks
 * for 6 %.
 */
export const BEVEL_WIDTH = 0.06;

/**
 * How far the surface direction turns at the very edge of a face: 1 turns it halfway
 * toward the neighboring face (45°), so two faces of a cube meet without a crease, as a
 * rounded edge does; lower values flatten the bevel. Every edge is beveled, also between
 * two voxels of a flat surface: at 1 those joints drew a dark and light grid over every
 * flat area (a road, a slab). 0.3 keeps a catch of light on the edges of the model and
 * leaves a faint joint that still tells the voxels apart.
 */
export const BEVEL_STRENGTH = 0.3;

/** Scale factors offered for the PNG capture, relative to the pixels of the viewport. */
export const CAPTURE_SCALES = [1, 2] as const;

/**
 * Largest number of pixels of a captured image. For the time of the capture, the canvas
 * and the buffers of the preview take that size, two of them multisampled: at 16
 * megapixels (4096 × 4096) they hold between one and two gigabytes of graphics memory,
 * which current desktop cards have. A larger request is scaled down.
 */
export const CAPTURE_MAX_PIXELS = 4096 * 4096;
