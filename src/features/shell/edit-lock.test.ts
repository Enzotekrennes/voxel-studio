/**
 * Unit tests of the words of the editing lock and of the "next step" refusals.
 */
import { describe, expect, test } from 'vitest';

import { EDIT_LOCK_EARLIER_STEP, EDIT_LOCK_PLAYBACK } from '../steps';

import { editLockMessage, nextStepRefusalMessage } from './edit-lock';

const EARLIER = { code: EDIT_LOCK_EARLIER_STEP, reason: 'earlier step' };
const PLAYBACK = { code: EDIT_LOCK_PLAYBACK, reason: 'playing' };

describe('editLockMessage', () => {
  test('says how to edit again for each lock of the steps', () => {
    expect(editLockMessage(EARLIER)).toBe(
      'Revenez à la dernière étape pour modifier la scène.',
    );
    expect(editLockMessage(PLAYBACK)).toBe('Arrêtez la lecture pour modifier la scène.');
  });

  test('falls back on a generic sentence for an unknown lock', () => {
    expect(editLockMessage({ code: 'other/lock', reason: '' })).toBe(
      'La scène ne peut pas être modifiée pour le moment.',
    );
  });
});

describe('nextStepRefusalMessage', () => {
  test('explains an empty current step and the step limit', () => {
    expect(nextStepRefusalMessage('current-step-empty', null)).toBe(
      "L'étape en cours est vide : posez au moins un voxel avant de passer à la suivante.",
    );
    expect(nextStepRefusalMessage('step-limit', null)).toBe(
      "Nombre maximal d'étapes atteint (65 535).",
    );
  });

  test('gives the message of the lock when editing is locked', () => {
    expect(nextStepRefusalMessage('editing-locked', PLAYBACK)).toBe(
      'Arrêtez la lecture pour modifier la scène.',
    );
  });

  test('says nothing without a scene or during a tool gesture', () => {
    expect(nextStepRefusalMessage('no-scene', null)).toBeNull();
    expect(nextStepRefusalMessage('gesture-in-progress', null)).toBeNull();
  });
});
