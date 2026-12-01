/**
 * Tool column on the left of the viewport: Ajouter, Supprimer, Peindre, then Boîte and
 * Remplissage, bound to the active tool of the editing store (all exclusive), then the
 * symmetry control. Exposes `Toolbar` and the description of each tool.
 * One tab stop for the whole column; Up and Down move between its buttons (roving
 * tabindex). While editing is locked (step replay), the tools and the symmetry control
 * are shown disabled with the reason.
 */
import { Fragment, useRef, type KeyboardEvent } from 'react';

import { ToolButton, type IconName } from '../../components/ui';
import { editingStore, useEditingStore, type ToolId } from '../editing';

import { editLockMessage } from './edit-lock';
import { SymmetryControl } from './SymmetryControl';

/** How a tool is presented in the column and in the viewport hint. */
export interface ToolDescription {
  readonly id: ToolId;
  /** Name in French. */
  readonly label: string;
  readonly icon: IconName;
  /** Key that selects the tool; it must match the editing shortcuts. */
  readonly shortcut: string;
  /** What a left click does with this tool, shown at the bottom of the viewport. */
  readonly hint: string;
  /** Whether a separator precedes the tool in the column: it starts a new group. */
  readonly startsGroup?: boolean;
}

/** Tools of the column, from top to bottom: editing modes first, then shape tools. */
export const TOOL_DESCRIPTIONS: readonly ToolDescription[] = [
  {
    id: 'add',
    label: 'Ajouter',
    icon: 'addVoxel',
    shortcut: 'A',
    hint: 'Clic : ajouter un voxel sur la face visée',
  },
  {
    id: 'remove',
    label: 'Supprimer',
    icon: 'removeVoxel',
    shortcut: 'E',
    hint: 'Clic : supprimer le voxel visé',
  },
  {
    id: 'paint',
    label: 'Peindre',
    icon: 'paint',
    shortcut: 'P',
    hint: 'Clic : peindre le voxel visé',
  },
  {
    id: 'box',
    label: 'Boîte',
    icon: 'box',
    shortcut: 'B',
    hint: 'Glisser : créer un pavé plein entre deux coins · Échap : annuler',
    startsGroup: true,
  },
  {
    id: 'fill',
    label: 'Remplissage',
    icon: 'fill',
    shortcut: 'R',
    hint: 'Clic : repeindre toute la zone contiguë de la même couleur',
  },
];

/** Line between two groups of the column; decorative, the buttons carry the meaning. */
function ToolSeparator() {
  return <hr className="toolbar__separator" aria-hidden="true" />;
}

/** Keys that move the focus in the column, and where to. */
function nextToolIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/**
 * Renders the 56px tool column. Clicking a tool, or pressing Enter or Space on it,
 * makes it the active tool of the editing store, unless editing is locked: the tools
 * are then disabled and their tooltip says how to edit again. The symmetry control comes
 * last, after a separator; see {@link SymmetryControl}.
 *
 * @returns The labelled toolbar.
 */
export function Toolbar() {
  const activeTool = useEditingStore((state) => state.activeTool);
  const editLock = useEditingStore((state) => state.editLock);
  const lockReason = editLock === null ? undefined : editLockMessage(editLock);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  // The tools, then the symmetry button.
  const buttonCount = TOOL_DESCRIPTIONS.length + 1;
  const symmetryIndex = TOOL_DESCRIPTIONS.length;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const next = nextToolIndex(event.key, index, buttonCount);
    if (next === null) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  // The tab stop of the column is the active tool, so Tab lands on the current choice.
  const activeIndex = Math.max(
    0,
    TOOL_DESCRIPTIONS.findIndex((tool) => tool.id === activeTool),
  );

  return (
    <div
      className="toolbar"
      role="toolbar"
      aria-label="Outils"
      aria-orientation="vertical"
    >
      {TOOL_DESCRIPTIONS.map((tool, index) => (
        <Fragment key={tool.id}>
          {tool.startsGroup === true ? <ToolSeparator /> : null}
          <ToolButton
            ref={(element) => {
              buttons.current[index] = element;
            }}
            label={tool.label}
            icon={tool.icon}
            shortcut={tool.shortcut}
            pressed={tool.id === activeTool}
            disabled={editLock !== null}
            disabledReason={lockReason}
            tabIndex={index === activeIndex ? 0 : -1}
            onSelect={() => {
              editingStore.getState().setActiveTool(tool.id);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
          />
        </Fragment>
      ))}
      <ToolSeparator />
      <SymmetryControl
        buttonRef={(element) => {
          buttons.current[symmetryIndex] = element;
        }}
        tabIndex={-1}
        disabledReason={lockReason}
        onKeyDown={(event) => {
          onKeyDown(event, symmetryIndex);
        }}
      />
    </div>
  );
}
