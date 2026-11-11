/**
 * Texts of the Box tool, in French: the dimensions of the box being dragged, the warning
 * given during the drag when it is too large to be created, and the message shown after
 * the release of such a box. Exposes pure formatting functions, so the wording is tested
 * without rendering. The bound itself is decided by the editing feature
 * (`MAX_BOX_VOXELS`).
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
 * Names the problem of a box above the bound, with its number of voxels and the limit:
 * the part shared by the warning of the drag and the message of the release.
 */
function boxTooLargeText(plan: BoxPlan): string {
  return `Boîte trop grande : ${NUMBER_FORMAT.format(plan.cellCount)} voxels, ${NUMBER_FORMAT.format(MAX_BOX_VOXELS)} au maximum.`;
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
  return `${boxTooLargeText(plan)} Rien ne sera créé.`;
}

/**
 * Says why the box that was just released created nothing.
 *
 * @param plan - Block of the refused box, from `refusedBox` of the editing store: one
 *   that covers more cells than the bound.
 * @returns A sentence that names the problem, gives the number of voxels and the limit,
 *   and says that nothing was created.
 */
export function boxRefusedMessage(plan: BoxPlan): string {
  return `${boxTooLargeText(plan)} Rien n'a été créé.`;
}
