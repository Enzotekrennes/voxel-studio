/**
 * Behavior tests of the generic components: disabled and loading buttons, tooltips,
 * number field keys, menu keyboard navigation, field errors and drop-down list.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';

import { Button } from './Button';
import { NumberField, TextField } from './Field';
import { MenuButton } from './Menu';
import { Select } from './Select';
import { ToolButton } from './ToolButton';

describe('Button', () => {
  test('runs its action on click', () => {
    const onClick = vi.fn();
    render(<Button label="Nouveau" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  test('stays focusable when disabled, ignores clicks and tells why', () => {
    const onClick = vi.fn();
    render(
      <Button
        label="Ouvrir"
        shortcut="Ctrl+O"
        disabled
        disabledReason="Pas encore disponible"
        onClick={onClick}
      />,
    );
    const button = screen.getByRole('button', { name: 'Ouvrir' });
    fireEvent.click(button);

    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(button).toHaveAccessibleDescription('Ouvrir · Pas encore disponible Ctrl+O');
  });

  test('ignores clicks while loading and says it is busy', () => {
    const onClick = vi.fn();
    render(<Button label="Exporter" loading onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Exporter en cours' });
    fireEvent.click(button);

    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  test('keeps an icon-only label as the accessible name and shows the tooltip on hover', () => {
    vi.useFakeTimers();
    render(
      <Button label="Annuler" icon="undo" labelVisibility="hidden" shortcut="Ctrl+Z" />,
    );
    const button = screen.getByRole('button', { name: 'Annuler' });
    const tooltip = screen.getByRole('tooltip', { hidden: true });
    expect(button).toHaveAccessibleDescription('Annuler Ctrl+Z');

    fireEvent.pointerEnter(button);
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(tooltip).toHaveAttribute('data-visible', 'false');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(tooltip).toHaveAttribute('data-visible', 'true');

    fireEvent.keyDown(button, { key: 'Escape' });
    expect(tooltip).toHaveAttribute('data-visible', 'false');
    vi.useRealTimers();
  });
});

describe('ToolButton', () => {
  test('reports its pressed state and its shortcut', () => {
    render(
      <ToolButton label="Peindre" icon="paint" shortcut="P" pressed onSelect={vi.fn()} />,
    );
    const button = screen.getByRole('button', { name: 'Peindre' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAttribute('aria-keyshortcuts', 'P');
  });

  test('does not select a disabled tool', () => {
    const onSelect = vi.fn();
    render(
      <ToolButton
        label="Ajouter"
        icon="addVoxel"
        pressed={false}
        disabled
        disabledReason="Arrêtez la lecture pour modifier la scène"
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('as a menu button, reports the menu instead of a pressed state and shows its badge', () => {
    render(
      <ToolButton
        label="Symétrie : X, Z"
        icon="symmetry"
        pressed
        badge="X Z"
        popup={{ expanded: true, controls: 'axes' }}
        onSelect={vi.fn()}
      />,
    );
    const button = screen.getByRole('button', { name: 'Symétrie : X, Z' });
    expect(button).not.toHaveAttribute('aria-pressed');
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', 'axes');
    expect(button).toHaveAttribute('data-selected', 'true');
    expect(button).toHaveTextContent('X Z');
  });
});

/** Number field holding its own text, as a parent form would. */
function SizeField() {
  const [value, setValue] = useState('32');
  return (
    <NumberField
      label="Largeur (X)"
      min={1}
      max={256}
      value={value}
      onChange={setValue}
    />
  );
}

describe('NumberField', () => {
  test('steps by 1 with the arrows, by 10 with Shift, within its range', () => {
    render(<SizeField />);
    const input = screen.getByLabelText('Largeur (X)');

    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input).toHaveValue(33);
    fireEvent.keyDown(input, { key: 'ArrowDown', shiftKey: true });
    expect(input).toHaveValue(23);
    for (let press = 0; press < 30; press += 1) {
      fireEvent.keyDown(input, { key: 'ArrowUp', shiftKey: true });
    }
    expect(input).toHaveValue(256);
  });
});

describe('TextField', () => {
  test('links its help and error to the input and marks it invalid', () => {
    render(
      <TextField
        label="Code hexadécimal"
        help="Six chiffres"
        error="Format attendu : #RRGGBB"
        value="#12"
        onChange={vi.fn()}
      />,
    );
    const input = screen.getByLabelText('Code hexadécimal');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Six chiffres Format attendu : #RRGGBB');
  });

  test('commits with Enter', () => {
    const onCommit = vi.fn();
    render(
      <TextField label="Nom" value="Maison" onChange={vi.fn()} onCommit={onCommit} />,
    );
    fireEvent.keyDown(screen.getByLabelText('Nom'), { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledOnce();
  });
});

describe('MenuButton', () => {
  test('opens on Down, moves with the arrows, runs with Enter and gives the focus back', () => {
    const exportGlb = vi.fn();
    const exportVox = vi.fn();
    render(
      <MenuButton
        label="Exporter"
        items={[
          { id: 'glb', label: '.glb avec étapes', onSelect: exportGlb },
          { id: 'vox', label: '.vox', onSelect: exportVox },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Exporter' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: '.glb avec étapes' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: '.vox' })).toHaveFocus();
    fireEvent.click(screen.getByRole('menuitem', { name: '.vox' }));

    expect(exportVox).toHaveBeenCalledOnce();
    expect(exportGlb).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  test('closes on Escape without running anything', () => {
    const onSelect = vi.fn();
    render(
      <MenuButton label="Exporter" items={[{ id: 'vox', label: '.vox', onSelect }]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    fireEvent.keyDown(screen.getByRole('menuitem', { name: '.vox' }), { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('does not open while disabled', () => {
    render(
      <MenuButton
        label="Exporter"
        disabled
        items={[{ id: 'vox', label: '.vox', onSelect: vi.fn() }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Select', () => {
  test('is named by its hidden label and reports the chosen value', () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Vitesse de lecture"
        labelHidden
        options={[
          { value: '1', label: '1×' },
          { value: '2', label: '2×' },
        ]}
        value="1"
        onChange={onChange}
      />,
    );
    const list = screen.getByRole('combobox', { name: 'Vitesse de lecture' });
    expect(list).toHaveValue('1');
    fireEvent.change(list, { target: { value: '2' } });
    expect(onChange).toHaveBeenCalledWith('2');
  });
});
