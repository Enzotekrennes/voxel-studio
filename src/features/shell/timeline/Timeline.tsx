/**
 * Step timeline of the bottom band: transport (start, previous, play/pause, next, end)
 * and replay speed on the left, the strip of steps with its status line in the middle,
 * the "Étape suivante" button on the right. Bound to the steps store and to the voxel
 * count per step of the scene being edited.
 * Exposes `Timeline`, given to `EditorShell` through its `timeline` prop. The rules of
 * the replay and of new steps live in the steps feature; this component only shows the
 * state, checks the step bounds and forwards the requests.
 */
import { useEffect, useMemo, useState } from 'react';

import { Button, Select, type SelectOption } from '../../../components/ui';
import { useEditingStore } from '../../editing';
import {
  PLAYBACK_SPEEDS,
  countVoxelsByStep,
  stepsStore,
  useStepsStore,
} from '../../steps';
import { editLockMessage, reportNextStepResult } from '../edit-lock';

import { StepStrip } from './StepStrip';
import {
  countShownVoxels,
  replayAnnouncement,
  stepStatusText,
  type ReplayState,
} from './timeline-text';
import './timeline.css';

/** Choices of the speed list, in the order of `PLAYBACK_SPEEDS`. */
const SPEED_OPTIONS: readonly SelectOption[] = PLAYBACK_SPEEDS.map((speed) => ({
  value: String(speed),
  label: `${String(speed).replace('.', ',')}×`,
}));

/** Help of a new scene, under the single empty step (design.md, timeline). */
const EMPTY_SCENE_HELP =
  "Posez des voxels : ils appartiennent à l'étape 1. N passe à l'étape suivante.";

/**
 * Shows a step if it exists: the bounds are checked here so that a stale request (a
 * click on a block of a scene just replaced) never reaches `goToStep`, which throws.
 */
function showStep(step: number): void {
  const { stepCount } = stepsStore.getState();
  if (!Number.isInteger(step) || step < 1 || step > stepCount) return;
  stepsStore.getState().goToStep(step);
}

/** Starts the replay, or pauses it when it is playing. */
function togglePlay(): void {
  const steps = stepsStore.getState();
  if (steps.playing) steps.pause();
  else steps.play();
}

/** Picks the replay speed from the value of the speed list. */
function selectSpeed(value: string): void {
  const speed = PLAYBACK_SPEEDS.find((candidate) => String(candidate) === value);
  if (speed !== undefined) stepsStore.getState().setPlaybackSpeed(speed);
}

/**
 * Renders the 96px timeline band. The voxel counts are computed again only when the
 * grid changes (`revision` of the editing store) or a step is added, not on each render.
 *
 * @returns The timeline: transport, speed, strip, status line, "Étape suivante" button
 *   and a live region announcing new steps and replay starts, pauses and ends.
 */
export function Timeline() {
  const session = useEditingStore((state) => state.session);
  const revision = useEditingStore((state) => state.revision);
  const editLock = useEditingStore((state) => state.editLock);
  const currentStep = useStepsStore((state) => state.currentStep);
  const stepCount = useStepsStore((state) => state.stepCount);
  const viewedStep = useStepsStore((state) => state.viewedStep);
  const playing = useStepsStore((state) => state.playing);
  const playbackSpeed = useStepsStore((state) => state.playbackSpeed);
  const [announcement, setAnnouncement] = useState('');

  const counts = useMemo(
    () => {
      if (session === null) return [0, 0];
      return countVoxelsByStep(session.scene.grid, stepCount);
    },
    // `revision` is the signal that the grid changed (the grid is mutated in place, its
    // identity never changes), so it must be a dependency although it is not read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, revision, stepCount],
  );

  useEffect(
    () =>
      stepsStore.subscribe((next, previous) => {
        const text = replayAnnouncement(next, previous);
        if (text !== null) setAnnouncement(text);
      }),
    [],
  );

  const noScene = session === null;
  const atFirst = viewedStep <= 1;
  const atLast = viewedStep >= stepCount;
  const replayState: ReplayState = playing
    ? 'playing'
    : atLast
      ? 'editing'
      : 'earlier-step';
  const emptyScene = stepCount === 1 && (counts[1] ?? 0) === 0;

  return (
    <div className="timeline">
      <div className="timeline__transport" role="group" aria-label="Relecture">
        <Button
          label="Aller au début"
          icon="toStart"
          variant="ghost"
          labelVisibility="hidden"
          tooltipPlacement="top"
          disabled={noScene || atFirst}
          disabledReason="Déjà à la première étape"
          onClick={() => {
            showStep(1);
          }}
        />
        <Button
          label="Reculer d'une étape"
          icon="previousStep"
          variant="ghost"
          labelVisibility="hidden"
          tooltipPlacement="top"
          disabled={noScene || atFirst}
          disabledReason="Déjà à la première étape"
          onClick={() => {
            showStep(viewedStep - 1);
          }}
        />
        <Button
          label={playing ? 'Pause' : 'Lire'}
          icon={playing ? 'pause' : 'play'}
          variant="ghost"
          labelVisibility="hidden"
          tooltipPlacement="top"
          shortcut="Espace"
          disabled={noScene || stepCount === 1}
          disabledReason="Une seule étape : rien à relire"
          onClick={togglePlay}
        />
        <Button
          label="Avancer d'une étape"
          icon="nextStepView"
          variant="ghost"
          labelVisibility="hidden"
          tooltipPlacement="top"
          disabled={noScene || atLast}
          disabledReason="Déjà à la dernière étape"
          onClick={() => {
            showStep(viewedStep + 1);
          }}
        />
        <Button
          label="Aller à la fin"
          icon="toEnd"
          variant="ghost"
          labelVisibility="hidden"
          tooltipPlacement="top"
          disabled={noScene || atLast}
          disabledReason="Déjà à la dernière étape"
          onClick={() => {
            stepsStore.getState().stop();
          }}
        />
        <Select
          label="Vitesse de lecture"
          labelHidden
          className="timeline__speed"
          options={SPEED_OPTIONS}
          value={String(playbackSpeed)}
          onChange={selectSpeed}
        />
      </div>

      <div className="timeline__steps">
        <div className="timeline__strip-row">
          <StepStrip
            stepCount={stepCount}
            currentStep={currentStep}
            viewedStep={viewedStep}
            counts={counts}
            onSelect={showStep}
            onTogglePlay={togglePlay}
          />
          {emptyScene ? <p className="timeline__help">{EMPTY_SCENE_HELP}</p> : null}
        </div>
        <p className="timeline__status" data-state={replayState}>
          {stepStatusText(
            viewedStep,
            stepCount,
            countShownVoxels(counts, viewedStep),
            replayState,
          )}
        </p>
      </div>

      <div className="timeline__end">
        <Button
          label="Étape suivante"
          icon="addStep"
          variant="primary"
          shortcut="N"
          tooltipPlacement="top"
          disabled={noScene || editLock !== null}
          disabledReason={editLock === null ? undefined : editLockMessage(editLock)}
          onClick={() => {
            reportNextStepResult(stepsStore.getState().nextStep());
          }}
        />
      </div>

      {/* A live region without the status role, so it is not mistaken for a message. */}
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
