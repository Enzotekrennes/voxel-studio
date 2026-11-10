/**
 * Scrolling row of step blocks in the middle of the timeline: one block per build step,
 * the current step (where new voxels go) marked "En cours", the playhead above the step
 * shown, the later steps dimmed, empty steps dashed, and a gauge of each step's voxels.
 * Exposes `StepStrip`. It moves nothing by itself: the parent maps the requests it
 * reports (`onSelect`, `onTogglePlay`) to the steps store.
 */
import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

import { hasKeyboardFocus } from '../../../components/ui';

import { stepBlockName, stepTooltipText } from './timeline-text';

/** Props of {@link StepStrip}. */
export interface StepStripProps {
  /** Number of steps of the scene, 1 or more: one block each. */
  readonly stepCount: number;
  /** Step new voxels are given, 1 to `stepCount`. */
  readonly currentStep: number;
  /** Step the replay shows, 1 to `stepCount`: the selected block, under the playhead. */
  readonly viewedStep: number;
  /** Voxel count per step, indexed by step number (see `countVoxelsByStep`). */
  readonly counts: readonly number[];
  /**
   * Asks to show a step: called with a step from 1 to `stepCount` when a block is clicked
   * or reached with the arrow, Home and End keys.
   */
  readonly onSelect: (step: number) => void;
  /** Asks to start or pause the replay: Space while the strip has the focus. */
  readonly onTogglePlay: () => void;
}

/** Hover time before the tooltip of a block appears, as for the other tooltips. */
const TOOLTIP_HOVER_DELAY_MS = 500;

/** Props of one step block. */
interface StepBlockProps {
  /** Step number. */
  readonly step: number;
  /** Number of voxels of that step alone. */
  readonly voxels: number;
  /** Height of the gauge, from 0 (empty) to 1 (fullest step). */
  readonly fill: number;
  /** Whether new voxels are given this step. */
  readonly current: boolean;
  /** Whether the replay shows this step (playhead, selected option). */
  readonly viewed: boolean;
  /** Whether the step comes after the one shown: its voxels are hidden, the block dimmed. */
  readonly hidden: boolean;
  /** Called on click with the step number. */
  readonly onSelect: (step: number) => void;
}

/**
 * One block of the strip, an option of the listbox. Memoized: during playback only the
 * blocks whose state changes render again, whatever the number of steps.
 */
const StepBlock = memo(function StepBlock({
  step,
  voxels,
  fill,
  current,
  viewed,
  hidden,
  onSelect,
}: StepBlockProps) {
  const gaugeStyle: CSSProperties & Record<'--step-fill', string> = {
    '--step-fill': String(fill),
  };
  const classes = ['step-block'];
  if (current) classes.push('step-block--current');
  if (viewed) classes.push('step-block--viewed');
  if (hidden) classes.push('step-block--hidden');
  if (voxels === 0) classes.push('step-block--empty');

  return (
    <div
      role="option"
      id={stepBlockId(step)}
      className={classes.join(' ')}
      data-step={step}
      aria-selected={viewed}
      aria-label={stepBlockName({ step, voxels, current, hidden })}
      // Roving tabindex: the block shown is the one tab stop of the strip.
      tabIndex={viewed ? 0 : -1}
      onClick={() => {
        onSelect(step);
      }}
    >
      <span className="step-block__label" aria-hidden="true">
        <span className="step-block__number">{step}</span>
        {current ? <span className="step-block__current">En cours</span> : null}
      </span>
      <span className="step-block__gauge" aria-hidden="true">
        <span className="step-block__gauge-fill" style={gaugeStyle} />
      </span>
    </div>
  );
});

/** DOM id of the block of a step; unique because the editor has a single timeline. */
function stepBlockId(step: number): string {
  return `timeline-step-${String(step)}`;
}

/** Step reached by a navigation key from the step shown, or `null` for other keys. */
function stepForKey(key: string, viewedStep: number, stepCount: number): number | null {
  if (key === 'ArrowLeft') return Math.max(1, viewedStep - 1);
  if (key === 'ArrowRight') return Math.min(stepCount, viewedStep + 1);
  if (key === 'Home') return 1;
  if (key === 'End') return stepCount;
  return null;
}

/**
 * Scrolls the strip horizontally, and only it, so that a block is fully visible with a
 * margin of one block around it when there is room.
 */
function keepBlockVisible(strip: HTMLElement, block: HTMLElement): void {
  const margin = block.offsetWidth;
  const start = block.offsetLeft - margin;
  const end = block.offsetLeft + block.offsetWidth + margin;
  if (start < strip.scrollLeft) strip.scrollLeft = Math.max(0, start);
  else if (end > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = end - strip.clientWidth;
  }
}

/**
 * Renders the steps as a horizontal listbox: one tab stop (the step shown), Left and
 * Right move one step, Home and End go to the first and last step, Space plays or
 * pauses. The step shown stays scrolled into view, also during playback, and the focus
 * follows it while it is inside the strip.
 *
 * @param props - See {@link StepStripProps}.
 * @returns The strip with the tooltip of the hovered or focused block.
 */
export function StepStrip({
  stepCount,
  currentStep,
  viewedStep,
  counts,
  onSelect,
  onTogglePlay,
}: StepStripProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | null>(null);
  const [hinted, setHinted] = useState<{ step: number; left: number } | null>(null);

  useEffect(() => {
    const strip = stripRef.current;
    const block = strip?.querySelector<HTMLElement>(`#${stepBlockId(viewedStep)}`);
    if (strip === null || block === null || block === undefined) return;
    keepBlockVisible(strip, block);
    // The focus follows the step shown (arrow keys, playback) but is never taken from
    // elsewhere in the editor.
    if (strip.contains(document.activeElement) && document.activeElement !== block) {
      block.focus({ preventScroll: true });
    }
  }, [viewedStep, stepCount]);

  useEffect(
    () => () => {
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  /** Where the tooltip of a block goes: above its middle, as the strip is scrolled now. */
  const placeHint = (block: HTMLElement): { step: number; left: number } | null => {
    const strip = stripRef.current;
    const step = Number(block.dataset.step);
    if (strip === null || !Number.isInteger(step)) return null;
    return { step, left: block.offsetLeft - strip.scrollLeft + block.offsetWidth / 2 };
  };

  /** Shows the tooltip of a block. */
  const hint = (block: HTMLElement): void => {
    setHinted(placeHint(block));
  };

  const cancelHover = (): void => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };

  const onPointerOver = (event: PointerEvent<HTMLDivElement>): void => {
    const block =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('.step-block')
        : null;
    cancelHover();
    if (block === null) {
      setHinted(null);
      return;
    }
    hoverTimer.current = window.setTimeout(() => {
      hint(block);
    }, TOOLTIP_HOVER_DELAY_MS);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) onTogglePlay();
      return;
    }
    const step = stepForKey(event.key, viewedStep, stepCount);
    if (step === null) return;
    event.preventDefault();
    if (step !== viewedStep) onSelect(step);
  };

  let maxCount = 1;
  for (let step = 1; step <= stepCount; step += 1) {
    maxCount = Math.max(maxCount, counts[step] ?? 0);
  }
  const hintedVoxels = hinted === null ? 0 : (counts[hinted.step] ?? 0);

  const hintStyle: (CSSProperties & Record<'--hint-left', string>) | undefined =
    hinted === null ? undefined : { '--hint-left': `${String(hinted.left)}px` };

  const blocks = [];
  for (let step = 1; step <= stepCount; step += 1) {
    const voxels = counts[step] ?? 0;
    blocks.push(
      <StepBlock
        key={step}
        step={step}
        voxels={voxels}
        fill={voxels / maxCount}
        current={step === currentStep}
        viewed={step === viewedStep}
        hidden={step > viewedStep}
        onSelect={onSelect}
      />,
    );
  }

  return (
    <div className="step-strip">
      <div
        ref={stripRef}
        className="step-strip__scroller"
        role="listbox"
        aria-label="Étapes"
        aria-orientation="horizontal"
        onKeyDown={onKeyDown}
        onPointerOver={onPointerOver}
        onPointerLeave={() => {
          cancelHover();
          setHinted(null);
        }}
        onPointerDown={() => {
          cancelHover();
          setHinted(null);
        }}
        onScroll={() => {
          // Keep the tooltip above its block while the strip scrolls under it.
          if (hinted === null) return;
          const block = document.getElementById(stepBlockId(hinted.step));
          setHinted(block === null ? null : placeHint(block));
        }}
        onFocus={(event) => {
          if (event.target instanceof HTMLElement && hasKeyboardFocus(event.target)) {
            hint(event.target);
          }
        }}
        onBlur={() => {
          setHinted(null);
        }}
      >
        {blocks}
      </div>
      <span
        className="tooltip tooltip--top step-strip__tooltip"
        aria-hidden="true"
        data-visible={hinted !== null}
        style={hintStyle}
      >
        {hinted === null
          ? null
          : stepTooltipText({
              step: hinted.step,
              voxels: hintedVoxels,
              current: false,
              hidden: false,
            })}
      </span>
    </div>
  );
}
