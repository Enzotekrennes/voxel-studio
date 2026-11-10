/**
 * Tool column on the left of the viewport: Ajouter, Supprimer, Peindre, bound to the
 * active tool of the editing store. Exposes `Toolbar` and the description of each tool.
 * One tab stop for the whole column; Up and Down move between tools (roving tabindex).
 * While editing is locked (step replay), the tools are shown disabled with the reason.
 */
import { useRef, type KeyboardEvent } from 'react';

import { ToolButton, type IconName } from '../../components/ui';
import { editingStore, useEditingStore, type ToolId } from '../editing';

import { editLockMessage } from './edit-lock';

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
}

/** Tools of the column, in design order (design.md, toolbar). */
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
];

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
 * are then disabled and their tooltip says how to edit again.
 *
 * @returns The labelled toolbar.
 */
export function Toolbar() {
  const activeTool = useEditingStore((state) => state.activeTool);
  const editLock = useEditingStore((state) => state.editLock);
  const lockReason = editLock === null ? undefined : editLockMessage(editLock);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const next = nextToolIndex(event.key, index, TOOL_DESCRIPTIONS.length);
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
        <ToolButton
          key={tool.id}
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
      ))}
    </div>
  );
}
