/**
 * Texts shown while a box is dragged with the Box tool, in French: its dimensions and
 * the warning given when it is too large to be created. Exposes pure formatting
 * functions, so the wording is tested without rendering. The bound itself is decided by
 * the editing feature (`MAX_BOX_VOXELS`).
 */
import { MAX_BOX_VOXELS, type BoxPlan } from '../editing';
import type { Vec3 } from '../scene';

/** French number format: groups of three digits separated by a narrow no-break space. */
const NUMBER_FORMAT = new Intl.NumberFormat('fr-FR');

/**
 * Writes the dimensions of a box as in the design.
 *
 * @param size - Number of cells on each axis, x (width), y (height), z (depth).
 * @returns For example « 12 × 4 × 8 »; thousands are grouped the French way.
 */
export function formatBoxSize(size: Vec3): string {
  return [size.x, size.y, size.z].map((value) => NUMBER_FORMAT.format(value)).join(' × ');
}

/**
 * Says why the box being dragged will not be created.
 *
 * @param plan - Preview of the box, from `boxPreview` of the editing store.
 * @returns `null` when the box can be created; otherwise a sentence that names the
 *   problem, gives the number of voxels and the limit, and says that nothing will be
 *   created.
 */
export function boxLimitMessage(plan: BoxPlan): string | null {
  if (!plan.exceedsLimit) return null;
  return `Boîte trop grande : ${NUMBER_FORMAT.format(plan.cellCount)} voxels, ${NUMBER_FORMAT.format(MAX_BOX_VOXELS)} au maximum. Rien ne sera créé.`;
}
