/**
 * Texts of the step timeline, in French: voxel counts, the status line under the strip,
 * the names of the step blocks and the announcements of replay changes.
 * Exposes pure formatting functions, so the wording is tested without rendering.
 */

/** French number format: groups of three digits separated by a narrow no-break space. */
const NUMBER_FORMAT = new Intl.NumberFormat('fr-FR');

/**
 * Writes a number of voxels.
 *
 * @param count - Number of voxels, 0 or more.
 * @returns For example "0 voxel", "1 voxel", "1 284 voxels" (French keeps the singular
 *   for 0 and 1).
 */
export function formatVoxelCount(count: number): string {
  return `${NUMBER_FORMAT.format(count)} ${count > 1 ? 'voxels' : 'voxel'}`;
}

/**
 * Number of voxels shown when the replay is on a step: those of that step and of every
 * step before it.
 *
 * @param counts - Voxel count per step, indexed by step number (see `countVoxelsByStep`).
 * @param viewedStep - Step the replay is positioned on, 1 or more.
 * @returns The sum of `counts[1]` to `counts[viewedStep]`; missing entries count as 0.
 */
export function countShownVoxels(counts: readonly number[], viewedStep: number): number {
  let total = 0;
  for (let step = 1; step <= viewedStep; step += 1) total += counts[step] ?? 0;
  return total;
}

/** What the replay is doing, as shown at the end of the status line. */
export type ReplayState = 'editing' | 'earlier-step' | 'playing';

/**
 * Status line under the strip, as in the design ("Étape 6 / 7 · 1 284 voxels"), with
 * the replay state spelled out when editing is not possible.
 *
 * @param viewedStep - Step the replay is positioned on.
 * @param stepCount - Number of steps of the scene.
 * @param shownVoxels - Number of voxels shown (see {@link countShownVoxels}).
 * @param state - What the replay is doing.
 * @returns The line, for example "Étape 2 / 7 · 34 voxels · Lecture en cours".
 */
export function stepStatusText(
  viewedStep: number,
  stepCount: number,
  shownVoxels: number,
  state: ReplayState,
): string {
  const base = `Étape ${NUMBER_FORMAT.format(viewedStep)} / ${NUMBER_FORMAT.format(stepCount)} · ${formatVoxelCount(shownVoxels)}`;
  if (state === 'playing') return `${base} · Lecture en cours`;
  if (state === 'earlier-step') return `${base} · Relecture, édition bloquée`;
  return base;
}

/** What a step block shows, for its accessible name and tooltip. */
export interface StepBlockText {
  /** Step number. */
  readonly step: number;
  /** Number of voxels of that step alone. */
  readonly voxels: number;
  /** Whether new voxels are given this step. */
  readonly current: boolean;
  /** Whether the step is after the one the replay shows, so its voxels are hidden. */
  readonly hidden: boolean;
}

/**
 * Tooltip of a step block, as in the design.
 *
 * @param block - The step and its count.
 * @returns For example "Étape 6 · 214 voxels".
 */
export function stepTooltipText({ step, voxels }: StepBlockText): string {
  return `Étape ${NUMBER_FORMAT.format(step)} · ${formatVoxelCount(voxels)}`;
}

/**
 * Accessible name of a step block: everything its look tells, in words.
 *
 * @param block - The step, its count and its states.
 * @returns For example "Étape 6, en cours, vide" or "Étape 7, 12 voxels, masquée".
 */
export function stepBlockName({ step, voxels, current, hidden }: StepBlockText): string {
  const parts = [`Étape ${NUMBER_FORMAT.format(step)}`];
  if (current) parts.push('en cours');
  parts.push(voxels === 0 ? 'vide' : formatVoxelCount(voxels));
  if (hidden) parts.push('masquée');
  return parts.join(', ');
}

/** The part of the steps state an announcement depends on. */
export interface ReplaySnapshot {
  readonly stepCount: number;
  readonly viewedStep: number;
  readonly playing: boolean;
}

/**
 * Sentence read by screen readers after a change of the steps, or `null` when the change
 * needs no announcement (the replay advancing by one step is visible and not read, to
 * keep screen readers quiet during playback).
 *
 * @param next - State after the change.
 * @param previous - State before the change.
 * @returns The announcement in French, or `null`.
 */
export function replayAnnouncement(
  next: ReplaySnapshot,
  previous: ReplaySnapshot,
): string | null {
  if (next.stepCount === previous.stepCount + 1 && next.viewedStep === next.stepCount) {
    return `Étape ${NUMBER_FORMAT.format(next.stepCount)} créée : les voxels posés maintenant lui appartiennent.`;
  }
  if (next.playing && !previous.playing) return 'Lecture lancée.';
  if (!next.playing && previous.playing) {
    return next.viewedStep === next.stepCount
      ? 'Lecture terminée : toutes les étapes sont affichées.'
      : `Lecture en pause à l'étape ${NUMBER_FORMAT.format(next.viewedStep)}.`;
  }
  return null;
}
