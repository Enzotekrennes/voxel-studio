/**
 * Unit tests of the timeline texts: French voxel counts, status line, names of the step
 * blocks and announcements of replay changes.
 */
import { describe, expect, test } from 'vitest';

import {
  countShownVoxels,
  formatVoxelCount,
  replayAnnouncement,
  stepBlockName,
  stepStatusText,
  stepTooltipText,
} from './timeline-text';

/** Narrow no-break space, the French thousands separator of `Intl.NumberFormat`. */
const THIN = ' ';

describe('formatVoxelCount', () => {
  test('keeps the singular for 0 and 1 and groups thousands', () => {
    expect(formatVoxelCount(0)).toBe('0 voxel');
    expect(formatVoxelCount(1)).toBe('1 voxel');
    expect(formatVoxelCount(2)).toBe('2 voxels');
    expect(formatVoxelCount(1284)).toBe(`1${THIN}284 voxels`);
  });
});

describe('countShownVoxels', () => {
  test('adds the voxels of the steps up to the one shown', () => {
    const counts = [0, 3, 0, 5, 7];
    expect(countShownVoxels(counts, 1)).toBe(3);
    expect(countShownVoxels(counts, 3)).toBe(8);
    expect(countShownVoxels(counts, 4)).toBe(15);
  });

  test('counts missing entries as 0', () => {
    expect(countShownVoxels([0, 2], 3)).toBe(2);
  });
});

describe('stepStatusText', () => {
  test('writes the design line and spells out the replay state', () => {
    expect(stepStatusText(6, 7, 1284, 'editing')).toBe(
      `Étape 6 / 7 · 1${THIN}284 voxels`,
    );
    expect(stepStatusText(2, 7, 34, 'playing')).toBe(
      'Étape 2 / 7 · 34 voxels · Lecture en cours',
    );
    expect(stepStatusText(2, 7, 34, 'earlier-step')).toBe(
      'Étape 2 / 7 · 34 voxels · Relecture, édition bloquée',
    );
  });
});

describe('step block texts', () => {
  test('name every state of a block in words', () => {
    expect(stepBlockName({ step: 6, voxels: 0, current: true, hidden: false })).toBe(
      'Étape 6, en cours, vide',
    );
    expect(stepBlockName({ step: 7, voxels: 12, current: false, hidden: true })).toBe(
      'Étape 7, 12 voxels, masquée',
    );
  });

  test('show the count of the step alone in the tooltip', () => {
    expect(stepTooltipText({ step: 6, voxels: 214, current: false, hidden: false })).toBe(
      'Étape 6 · 214 voxels',
    );
  });
});

describe('replayAnnouncement', () => {
  const rest = { stepCount: 3, viewedStep: 3, playing: false };

  test('announces a new step', () => {
    expect(
      replayAnnouncement({ stepCount: 4, viewedStep: 4, playing: false }, rest),
    ).toBe('Étape 4 créée : les voxels posés maintenant lui appartiennent.');
  });

  test('announces the start, the pause and the end of the replay', () => {
    const playing = { stepCount: 3, viewedStep: 1, playing: true };
    expect(replayAnnouncement(playing, rest)).toBe('Lecture lancée.');
    expect(
      replayAnnouncement({ ...playing, viewedStep: 2, playing: false }, playing),
    ).toBe("Lecture en pause à l'étape 2.");
    expect(replayAnnouncement(rest, { ...playing, viewedStep: 2 })).toBe(
      'Lecture terminée : toutes les étapes sont affichées.',
    );
  });

  test('stays quiet while the replay advances', () => {
    expect(
      replayAnnouncement(
        { stepCount: 3, viewedStep: 2, playing: true },
        { stepCount: 3, viewedStep: 1, playing: true },
      ),
    ).toBeNull();
  });
});
