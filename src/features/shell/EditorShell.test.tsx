/**
 * Component tests of the editor shell, with the 3D view replaced by a stub (the test DOM
 * has no WebGL): first scene, tools, palette, "Nouvelle scène" dialog, undo/redo
 * buttons, scene name and save status, the switch of the maquette preview, shortcut
 * help, file-action extension point, narrow-window message, and the step timeline with
 * the editing lock it drives.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { clearToasts } from '../../components/ui';
import { editingStore } from '../editing';
import { createCommand, type Scene } from '../scene';
import { EDIT_LOCK_PLAYBACK, stepsStore } from '../steps';
import { markSavedToFile } from '../storage';
import type { ViewportEngine, ViewportProps } from '../viewport';
import {
  renderModeStore,
  type MaquetteAvailability,
  type MaquetteUnavailableReason,
  type RenderMode,
} from '../viewport/maquette';

import { EditorShell } from './EditorShell';
import type { FileActionContext } from './file-actions';
import { stubBrowser } from './test-support';
import { Timeline } from './timeline/Timeline';

/** Calls made by the shell to the stub engine of the viewport. */
const engineCalls = vi.hoisted(() => ({
  rebuildAllChunks: 0,
  mounts: 0,
  maxVisibleStep: 0,
  symmetryPlanes: null as { x: boolean; y: boolean; z: boolean } | null,
  /** Render modes the stub engines were asked to show, oldest first. */
  renderModes: [] as string[],
  /** Why the stub engines cannot show the maquette preview; `null` when they can. */
  maquetteFailure: null as string | null,
  /** Whether the stub viewport fails to start, as an engine that cannot be created. */
  viewportFailure: false,
  /**
   * Makes the live stub engine lose the maquette preview it shows, as a frame that
   * cannot be drawn does; set by the stub viewport.
   */
  loseMaquette: (reason: string): void => {
    throw new Error(`No stub engine to lose the preview (${reason}).`);
  },
}));

vi.mock('../viewport', async (importOriginal) => {
  const { useEffect } = await import('react');
  const original = await importOriginal<typeof import('../viewport')>();
  /** Stand-in of the viewport: hands a minimal engine to the shell, draws nothing. */
  function StubViewport({ scene, onEngineChange }: ViewportProps) {
    useEffect(() => {
      if (engineCalls.viewportFailure) throw new Error('Simulated: no WebGL context.');
      engineCalls.mounts += 1;
      let availability: MaquetteAvailability = { available: true };
      const lostListeners = new Set<() => void>();
      engineCalls.loseMaquette = (reason) => {
        availability = {
          available: false,
          reason: reason as MaquetteUnavailableReason,
        };
        for (const listener of lostListeners) listener();
      };
      const engine = {
        scene,
        canvas: document.createElement('canvas'),
        // As the real engine: it finds out that the preview cannot run when asked for it.
        get maquetteAvailability() {
          return availability;
        },
        setRenderMode: (mode: RenderMode): RenderMode => {
          engineCalls.renderModes.push(mode);
          if (mode === 'maquette' && engineCalls.maquetteFailure !== null) {
            availability = {
              available: false,
              reason: engineCalls.maquetteFailure as MaquetteUnavailableReason,
            };
            return 'edit';
          }
          return mode;
        },
        onMaquetteLost: (listener: () => void) => {
          lostListeners.add(listener);
          return () => {
            lostListeners.delete(listener);
          };
        },
        pointerRay: () => null,
        setCursor: () => undefined,
        setSymmetryPlanes: (axes: { x: boolean; y: boolean; z: boolean }) => {
          engineCalls.symmetryPlanes = { ...axes };
        },
        syncChunks: () => undefined,
        onCameraChange: () => () => undefined,
        setMaxVisibleStep: (step: number) => {
          engineCalls.maxVisibleStep = step;
        },
        rebuildAllChunks: () => {
          engineCalls.rebuildAllChunks += 1;
        },
      };
      // The shell only uses these members of the engine; the stub has no WebGL to offer.
      onEngineChange?.(engine as unknown as ViewportEngine);
      return () => {
        onEngineChange?.(null);
      };
    }, [scene, onEngineChange]);
    return <canvas data-testid="viewport-stub" tabIndex={0} />;
  }
  return { ...original, Viewport: StubViewport, isWebGL2Available: () => true };
});

/** Scene currently open in the editing store. */
function openScene(): Scene {
  const scene = editingStore.getState().session?.scene;
  if (scene === undefined) throw new Error('No scene is open.');
  return scene;
}

/**
 * Lays one voxel at a ground cell of the open scene, at the current step, as a click
 * with the Add tool would.
 *
 * @param x - Column on the x axis.
 * @param z - Column on the z axis.
 */
function layVoxel(x: number, z: number): void {
  const scene = openScene();
  act(() => {
    editingStore
      .getState()
      .execute(
        createCommand(scene.grid, [{ x, y: 0, z, color: 5, step: scene.currentStep }]),
      );
  });
}

beforeEach(() => {
  stubBrowser(true);
  editingStore.getState().closeScene();
  stepsStore.getState().setPlaybackSpeed(1);
  editingStore.getState().setActiveTool('add');
  editingStore.getState().setActiveColor(1);
  engineCalls.rebuildAllChunks = 0;
  engineCalls.mounts = 0;
  engineCalls.maxVisibleStep = 0;
  engineCalls.symmetryPlanes = null;
  engineCalls.renderModes = [];
  engineCalls.maquetteFailure = null;
  engineCalls.viewportFailure = false;
  renderModeStore.setState({ mode: 'edit', availability: { available: true } });
  for (const axis of ['x', 'y', 'z'] as const) {
    editingStore.getState().setSymmetryAxis(axis, false);
  }
});

afterEach(() => {
  act(() => {
    clearToasts();
  });
  vi.unstubAllGlobals();
});

describe('layout', () => {
  test('opens an empty 32³ scene on first launch and focuses the viewport', () => {
    render(<EditorShell />);

    expect(openScene().grid.size).toEqual({ x: 32, y: 32, z: 32 });
    expect(screen.getByTestId('viewport-stub')).toHaveFocus();
    expect(screen.getByRole('banner')).toHaveTextContent('Voxel Studio');
    expect(screen.getByRole('toolbar', { name: 'Outils' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Palette' })).toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  test('renders the timeline slot only when given', () => {
    render(<EditorShell timeline={<p>Frise</p>} />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Frise');
  });

  test('replaces the editor with a message below 1024px of width', () => {
    stubBrowser(false);
    render(<EditorShell />);

    expect(screen.getByRole('main')).toHaveTextContent(
      "Voxel Studio se manipule à la souris et au clavier, sur un écran d'au moins 1024 px de large.",
    );
    expect(screen.queryByTestId('viewport-stub')).toBeNull();
  });

  test('offers a skip link to the viewport as the first element', () => {
    render(<EditorShell />);
    const skip = screen.getByRole('link', { name: 'Aller au viewport' });
    expect(document.querySelector('a, button, [tabindex]')).toBe(skip);
    screen.getByRole('button', { name: 'Nouveau' }).focus();
    fireEvent.click(skip);
    expect(screen.getByTestId('viewport-stub')).toHaveFocus();
  });
});

describe('tools', () => {
  test('selects a tool by click and shows it pressed', () => {
    render(<EditorShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));

    expect(editingStore.getState().activeTool).toBe('remove');
    expect(screen.getByRole('button', { name: 'Supprimer' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Ajouter' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('Clic : supprimer le voxel visé')).toBeInTheDocument();
  });

  test('follows the tool shortcuts and moves between tools with the arrows', () => {
    render(<EditorShell />);
    fireEvent.keyDown(window, { key: 'p' });
    const paint = screen.getByRole('button', { name: 'Peindre' });
    expect(paint).toHaveAttribute('aria-pressed', 'true');
    expect(paint).toHaveAttribute('tabindex', '0');

    paint.focus();
    fireEvent.keyDown(paint, { key: 'ArrowDown' });
    expect(screen.getByRole('button', { name: 'Boîte' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'End' });
    expect(screen.getByRole('button', { name: 'Symétrie désactivée' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' });
    expect(screen.getByRole('button', { name: 'Ajouter' })).toHaveFocus();
  });

  test('offers Boîte (B) and Remplissage (R), exclusive with the other tools, each with its hint', () => {
    render(<EditorShell />);
    const box = screen.getByRole('button', { name: 'Boîte' });
    expect(box).toHaveAttribute('aria-keyshortcuts', 'B');
    fireEvent.click(box);
    expect(editingStore.getState().activeTool).toBe('box');
    expect(box).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Ajouter' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(
      screen.getByText(
        'Glisser : créer un pavé plein entre deux coins · Échap : annuler',
      ),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByRole('button', { name: 'Remplissage' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(box).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByText('Clic : repeindre toute la zone contiguë de la même couleur'),
    ).toBeInTheDocument();
  });

  test('shows the dimensions of the box being dragged, and warns when it is too large', () => {
    render(<EditorShell />);
    act(() => {
      editingStore.getState().setBoxPreview({
        region: { min: { x: 0, y: 0, z: 0 }, max: { x: 11, y: 3, z: 7 } },
        mirrors: [],
        size: { x: 12, y: 4, z: 8 },
        cellCount: 384,
        exceedsLimit: false,
      });
    });
    expect(screen.getByTestId('box-size')).toHaveTextContent('12 × 4 × 8');
    expect(screen.queryByText(/Boîte trop grande/)).toBeNull();

    act(() => {
      editingStore.getState().setBoxPreview({
        region: { min: { x: 0, y: 0, z: 0 }, max: { x: 99, y: 99, z: 99 } },
        mirrors: [],
        size: { x: 100, y: 100, z: 100 },
        cellCount: 1_000_000,
        exceedsLimit: true,
      });
    });
    // Shown in the hint and announced by the live region.
    expect(screen.getAllByText(/^Boîte trop grande : 1\s000\s000 voxels/)).toHaveLength(
      2,
    );

    act(() => {
      editingStore.getState().setBoxPreview(null);
    });
    expect(screen.queryByTestId('box-size')).toBeNull();
    expect(screen.queryByText(/Boîte trop grande/)).toBeNull();
  });

  test('says why nothing was created when a box too large is released', () => {
    render(<EditorShell />);
    const tooLarge = {
      region: { min: { x: 0, y: 0, z: 0 }, max: { x: 60, y: 70, z: 60 } },
      mirrors: [],
      size: { x: 61, y: 71, z: 61 },
      cellCount: 264_191,
      exceedsLimit: true,
    };
    expect(screen.queryByRole('status')).toBeNull();

    // As the pointer controller does at the release: the preview goes, the refusal comes.
    act(() => {
      editingStore.getState().setBoxPreview(tooLarge);
    });
    act(() => {
      editingStore.getState().setBoxPreview(null);
      editingStore.getState().notifyBoxRefused(tooLarge);
    });

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Boîte trop grande : 264\s191 voxels, 262\s144 au maximum\. Rien n'a été créé\.$/,
    );
  });
});

describe('symmetry', () => {
  test('opens the menu of axes, turns axes on independently and shows them in a badge', () => {
    render(<EditorShell />);
    const button = screen.getByRole('button', { name: 'Symétrie désactivée' });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(engineCalls.symmetryPlanes).toEqual({ x: false, y: false, z: false });

    fireEvent.click(button);
    const menu = screen.getByRole('menu', { name: 'Axes de symétrie' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const items = within(menu).getAllByRole('menuitemcheckbox');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveFocus();

    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /Axe X/ }));
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /Axe Z/ }));

    expect(editingStore.getState().symmetry).toEqual({ x: true, y: false, z: true });
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Axe X/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(menu).getByRole('menuitemcheckbox', { name: /Axe Y/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    // The setting reaches the mirror planes of the viewport.
    expect(engineCalls.symmetryPlanes).toEqual({ x: true, y: false, z: true });
    // Named, announced and badged.
    const active = screen.getByRole('button', { name: 'Symétrie : X, Z' });
    // The thin space between the letters is normalized to a space.
    expect(active).toHaveTextContent('X Z');
    expect(
      screen.getByText('Symétrie : X, Z', { selector: '[aria-live]' }),
    ).toBeInTheDocument();
  });

  test('works from the keyboard: arrows, Space, Escape gives the focus back', () => {
    render(<EditorShell />);
    const button = screen.getByRole('button', { name: 'Symétrie désactivée' });
    act(() => {
      button.focus();
    });
    fireEvent.keyDown(button, { key: 'ArrowRight' });
    const menu = screen.getByRole('menu', { name: 'Axes de symétrie' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    const axisY = within(menu).getByRole('menuitemcheckbox', { name: /Axe Y/ });
    expect(axisY).toHaveFocus();
    // A native button turns Space and Enter into a click.
    fireEvent.click(axisY);
    expect(editingStore.getState().symmetry.y).toBe(true);

    fireEvent.keyDown(axisY, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Symétrie : Y' })).toHaveFocus();
  });

  test('S toggles the X axis from anywhere', () => {
    render(<EditorShell />);
    fireEvent.keyDown(window, { key: 's' });
    expect(screen.getByRole('button', { name: 'Symétrie : X' })).toBeInTheDocument();
    expect(engineCalls.symmetryPlanes).toEqual({ x: true, y: false, z: false });
    fireEvent.keyDown(window, { key: 's' });
    expect(
      screen.getByRole('button', { name: 'Symétrie désactivée' }),
    ).toBeInTheDocument();
  });

  test('is disabled with the reason while editing is locked', () => {
    render(<EditorShell />);
    act(() => {
      editingStore
        .getState()
        .setEditLock({ code: EDIT_LOCK_PLAYBACK, reason: 'Locked by the test.' });
    });
    const button = screen.getByRole('button', { name: 'Symétrie désactivée' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(
      'Symétrie désactivée · Arrêtez la lecture pour modifier la scène. S',
    );
    fireEvent.click(button);
    expect(screen.queryByRole('menu')).toBeNull();
    act(() => {
      editingStore.getState().setEditLock(null);
    });
  });
});

describe('palette', () => {
  test('shows 255 colors and selects one by click', () => {
    render(<EditorShell />);
    expect(screen.getAllByRole('gridcell')).toHaveLength(255);

    const swatch = screen.getByRole('gridcell', { name: /^Couleur 42,/ });
    fireEvent.click(swatch);

    expect(editingStore.getState().activeColor).toBe(42);
    expect(swatch).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Couleur 42')).toBeInTheDocument();
  });

  test('selects with the keyboard: arrows move, Enter chooses', () => {
    render(<EditorShell />);
    const first = screen.getByRole('gridcell', { name: /^Couleur 1,/ });
    expect(first).toHaveAttribute('tabindex', '0');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' });

    const target = screen.getByRole('gridcell', { name: /^Couleur 18,/ });
    expect(target).toHaveFocus();
    expect(editingStore.getState().activeColor).toBe(1);
    fireEvent.keyDown(target, { key: 'Enter' });
    expect(editingStore.getState().activeColor).toBe(18);
  });

  test('stops at the edges of the grid', () => {
    render(<EditorShell />);
    const first = screen.getByRole('gridcell', { name: /^Couleur 1,/ });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'End', ctrlKey: true });
    expect(screen.getByRole('gridcell', { name: /^Couleur 255,/ })).toHaveFocus();
  });

  test('edits the active color from its hex code and redraws the voxels', async () => {
    render(<EditorShell />);
    fireEvent.click(screen.getByRole('gridcell', { name: /^Couleur 42,/ }));
    const hexField = screen.getByLabelText('Code hexadécimal');
    fireEvent.change(hexField, { target: { value: '#12AB9C' } });
    fireEvent.keyDown(hexField, { key: 'Enter' });

    expect(openScene().palette.getColor(42)).toEqual({ r: 18, g: 171, b: 156, a: 255 });
    expect(
      screen.getByRole('gridcell', { name: 'Couleur 42, #12AB9C' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(engineCalls.rebuildAllChunks).toBe(1);
    });
  });

  test('refuses an invalid hex code with a message and keeps the color', () => {
    render(<EditorShell />);
    const before = openScene().palette.getColor(1);
    const hexField = screen.getByLabelText('Code hexadécimal');
    fireEvent.change(hexField, { target: { value: '#12' } });
    fireEvent.blur(hexField);

    expect(
      screen.getByText('Format attendu : #RRGGBB, par exemple #8F6A4B.'),
    ).toBeVisible();
    expect(hexField).toHaveAttribute('aria-invalid', 'true');
    expect(openScene().palette.getColor(1)).toEqual(before);
  });

  test('edits the active color from the color picker', () => {
    render(<EditorShell />);
    const picker = screen.getByLabelText('Modifier la couleur 1');
    fireEvent.change(picker, { target: { value: '#ff8800' } });
    expect(openScene().palette.getColor(1)).toEqual({ r: 255, g: 136, b: 0, a: 255 });
  });
});

describe('Nouvelle scène dialog', () => {
  /** Opens the dialog from the top bar and returns its X, Y and Z fields. */
  function openDialog() {
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    const dialog = screen.getByRole('dialog', { name: 'Nouvelle scène' });
    return {
      dialog,
      x: screen.getByLabelText('Largeur (X)'),
      y: screen.getByLabelText('Hauteur (Y)'),
      z: screen.getByLabelText('Profondeur (Z)'),
      create: screen.getByRole('button', { name: 'Créer la scène' }),
    };
  }

  test.each([
    ['0', 'Entre 1 et 256.'],
    ['300', 'Entre 1 et 256.'],
    ['', 'Saisissez une taille.'],
    ['1.5', 'Saisissez un nombre entier.'],
  ])('refuses a size of %j with "%s" and creates nothing', (text, message) => {
    render(<EditorShell />);
    const sceneBefore = openScene();
    const { dialog, x, create } = openDialog();
    fireEvent.change(x, { target: { value: text } });

    expect(screen.getByText(message)).toBeVisible();
    expect(x).toHaveAttribute('aria-invalid', 'true');
    expect(create).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(create);
    fireEvent.submit(create.closest('form') ?? dialog);

    expect(openScene()).toBe(sceneBefore);
    expect(dialog).toHaveAttribute('open');
  });

  test('creates the scene with the typed size and shows it in the viewport', () => {
    render(<EditorShell />);
    const sceneBefore = openScene();
    const mountsBefore = engineCalls.mounts;
    const { dialog, x, y, create } = openDialog();
    fireEvent.change(x, { target: { value: '16' } });
    fireEvent.change(y, { target: { value: '8' } });
    fireEvent.click(create);

    const created = openScene();
    expect(created).not.toBe(sceneBefore);
    expect(created.grid.size).toEqual({ x: 16, y: 8, z: 32 });
    expect(dialog).not.toHaveAttribute('open');
    expect(engineCalls.mounts).toBe(mountsBefore + 1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nouvelle scène de 16 × 8 × 32 voxels.',
    );
  });

  test('names the scene from the Nom field, "Scène sans titre" by default', () => {
    render(<EditorShell />);
    expect(openScene().name).toBe('Scène sans titre');

    openDialog();
    const name = screen.getByLabelText('Nom');
    expect(name).toHaveValue('Scène sans titre');
    fireEvent.change(name, { target: { value: '  Phare breton ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Créer la scène' }));

    expect(openScene().name).toBe('Phare breton');
    expect(screen.getByRole('banner')).toHaveTextContent('Phare breton');
  });

  test('warns that the current scene is not saved and offers to save it first', async () => {
    const save = vi.fn();
    render(<EditorShell fileActions={{ save }} />);
    const { dialog } = openDialog();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));

    layVoxel(0, 0);
    openDialog();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      "La scène actuelle n'est pas enregistrée dans un fichier. Créer une nouvelle scène la remplacera.",
    );
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: "Enregistrer d'abord" }));

    expect(dialog).toHaveAttribute('open');
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
  });

  test('offers no save button in the warning while saving is not available', () => {
    render(<EditorShell />);
    layVoxel(0, 0);
    const { dialog } = openDialog();

    expect(within(dialog).getByRole('alert')).toBeVisible();
    expect(
      within(dialog).queryByRole('button', { name: "Enregistrer d'abord" }),
    ).toBeNull();
  });

  test('fills the three axes from a preset', () => {
    render(<EditorShell />);
    const { x, y, z } = openDialog();
    fireEvent.click(screen.getByRole('button', { name: '64³' }));
    expect([x, y, z].map((input) => (input as HTMLInputElement).value)).toEqual([
      '64',
      '64',
      '64',
    ]);
  });

  test('closes without creating anything on Annuler, and opens with Ctrl+Alt+N', () => {
    render(<EditorShell />);
    const sceneBefore = openScene();
    fireEvent.keyDown(window, { key: 'n', ctrlKey: true, altKey: true });
    const dialog = screen.getByRole('dialog', { name: 'Nouvelle scène' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));

    expect(dialog).not.toHaveAttribute('open');
    expect(openScene()).toBe(sceneBefore);
  });

  test('turns the tool shortcuts off while open', () => {
    render(<EditorShell />);
    openDialog();
    fireEvent.keyDown(window, { key: 'e' });
    expect(editingStore.getState().activeTool).toBe('add');
  });
});

describe('top bar', () => {
  test('enables undo and redo with the history and runs them', () => {
    render(<EditorShell />);
    const undo = screen.getByRole('button', { name: 'Annuler' });
    const redo = screen.getByRole('button', { name: 'Rétablir' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    expect(redo).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      const scene = openScene();
      editingStore
        .getState()
        .execute(createCommand(scene.grid, [{ x: 1, y: 0, z: 1, color: 5, step: 1 }]));
    });
    expect(undo).not.toHaveAttribute('aria-disabled');
    fireEvent.click(undo);

    expect(openScene().grid.getVoxel(1, 0, 1).color).toBe(0);
    expect(redo).not.toHaveAttribute('aria-disabled');
    fireEvent.click(redo);
    expect(openScene().grid.getVoxel(1, 0, 1).color).toBe(5);
  });

  test('shows the scene name and whether it has changes not saved in a file', () => {
    render(<EditorShell />);
    const banner = screen.getByRole('banner');
    expect(banner).toHaveTextContent('Scène sans titre');
    expect(within(banner).getByText('Enregistré')).toBeVisible();

    layVoxel(0, 0);
    expect(within(banner).getByText('Modifications non enregistrées')).toBeVisible();
    expect(within(banner).queryByText('Enregistré')).toBeNull();

    act(() => {
      markSavedToFile();
    });
    expect(within(banner).getByText('Enregistré')).toBeVisible();
  });

  test('counts an edited palette color as an unsaved change', () => {
    render(<EditorShell />);
    fireEvent.change(screen.getByLabelText(/Modifier/), { target: { value: '#102030' } });

    expect(
      within(screen.getByRole('banner')).getByText('Modifications non enregistrées'),
    ).toBeVisible();
  });

  test('shows the file actions disabled until a handler is plugged in', () => {
    render(<EditorShell />);
    for (const name of [
      'Ouvrir',
      'Enregistrer',
      'Importer .vox',
      'Exporter',
      'Capture PNG',
      'Taille de la capture',
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(
        expect.stringContaining('Pas encore disponible'),
      );
    }
  });

  test('runs a plugged file action with the scene, from its button and its shortcut', async () => {
    const save = vi.fn((context: FileActionContext) => {
      expect(context.scene).toBeDefined();
    });
    let finishExport: () => void = () => undefined;
    const exportGlb = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishExport = resolve;
        }),
    );
    render(<EditorShell fileActions={{ save, exportGlb }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => {
      expect(save).toHaveBeenCalledOnce();
    });
    const context = save.mock.calls[0]?.[0];
    expect(context?.scene).toBe(openScene());
    expect(context?.engine).not.toBeNull();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Enregistrer' })).not.toHaveAttribute(
        'aria-busy',
      );
    });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '.glb avec étapes' }));
    expect(
      await screen.findByRole('button', { name: 'Exporter en cours' }),
    ).toHaveAttribute('aria-busy', 'true');
    act(() => {
      finishExport();
    });
    expect(await screen.findByRole('button', { name: 'Exporter' })).not.toHaveAttribute(
      'aria-busy',
    );
    expect(screen.queryByRole('menuitem', { name: '.vox' })).toBeNull();
  });

  test('reports a failing file action as an error message', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <EditorShell
        fileActions={{
          capturePng: () => {
            throw new Error('GPU lost');
          },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Capture PNG' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '« Capture PNG » a échoué de façon inattendue.',
    );
    consoleError.mockRestore();
  });

  test('offers the maquette preview as a switch, off at start, and shows the viewport in the mode chosen', () => {
    render(<EditorShell />);
    const preview = screen.getByRole('switch', { name: 'Aperçu maquette' });
    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(preview).not.toHaveAttribute('aria-disabled');
    expect(engineCalls.renderModes).toEqual(['edit']);

    // A native button turns Space and Enter into a click.
    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'true');
    expect(engineCalls.renderModes).toEqual(['edit', 'maquette']);
    // Editing goes on in the preview: no tool is disabled.
    expect(screen.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
      'aria-disabled',
    );

    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(engineCalls.renderModes).toEqual(['edit', 'maquette', 'edit']);
  });

  test('sits between the history buttons and the capture buttons, before the shortcut help', () => {
    render(<EditorShell />);
    const names = within(screen.getByRole('banner'))
      .getAllByRole('button')
      .concat(screen.getAllByRole('switch'))
      .sort((a, b) =>
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      .map((control) => control.textContent);

    expect(names.slice(-6)).toEqual([
      'Annuler',
      'Rétablir',
      'Aperçu maquette',
      'Capture PNG',
      'Taille de la capture',
      'Raccourcis',
    ]);
  });

  test('captures at the size of the viewport in one click, and at twice that size from the menu of sizes', async () => {
    let finishCapture: () => void = () => undefined;
    const capturePng = vi.fn();
    const capturePngDouble = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishCapture = resolve;
        }),
    );
    render(<EditorShell fileActions={{ capturePng, capturePngDouble }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Capture PNG' }));
    await waitFor(() => {
      expect(capturePng).toHaveBeenCalledOnce();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Capture PNG' })).not.toHaveAttribute(
        'aria-busy',
      );
    });

    const sizes = screen.getByRole('button', { name: 'Taille de la capture' });
    expect(sizes).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(sizes);
    expect(
      within(screen.getByRole('menu', { name: 'Taille de la capture' }))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['×1 · taille de la vue', '×2 · double taille']);
    fireEvent.click(screen.getByRole('menuitem', { name: '×2 · double taille' }));

    // While it runs: the main button is busy, the menu cannot open, and says why.
    expect(
      await screen.findByRole('button', { name: 'Capture PNG en cours' }),
    ).toHaveAttribute('aria-busy', 'true');
    expect(capturePngDouble).toHaveBeenCalledOnce();
    expect(capturePng).toHaveBeenCalledOnce();
    const busySizes = screen.getByRole('button', { name: 'Taille de la capture' });
    expect(busySizes).toHaveAttribute('aria-disabled', 'true');
    expect(busySizes).toHaveAccessibleDescription(
      expect.stringContaining('Capture en cours'),
    );
    fireEvent.click(busySizes);
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => {
      finishCapture();
    });
    expect(
      await screen.findByRole('button', { name: 'Capture PNG' }),
    ).not.toHaveAttribute('aria-busy');
    expect(
      screen.getByRole('button', { name: 'Taille de la capture' }),
    ).not.toHaveAttribute('aria-disabled');
  });

  test('offers only the capture sizes that are plugged in', () => {
    render(<EditorShell fileActions={{ capturePng: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Taille de la capture' }));

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      '×1 · taille de la vue',
    ]);
  });

  test('keeps the preview for the next scene: its viewport opens in the mode chosen', () => {
    render(<EditorShell />);
    fireEvent.click(screen.getByRole('switch', { name: 'Aperçu maquette' }));
    engineCalls.renderModes = [];

    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer la scène' }));

    expect(engineCalls.renderModes).toEqual(['maquette']);
    expect(screen.getByRole('switch', { name: 'Aperçu maquette' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('when the preview cannot start, says so once, turns the switch off and disables it with the reason', () => {
    engineCalls.maquetteFailure = 'float-render-target-unsupported';
    render(<EditorShell />);
    const preview = screen.getByRole('switch', { name: 'Aperçu maquette' });

    fireEvent.click(preview);

    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(preview).toHaveAttribute('aria-disabled', 'true');
    expect(preview).toHaveAccessibleDescription(
      'Aperçu maquette · Indisponible : cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Aperçu maquette indisponible : cette carte graphique ou ce navigateur ne gère pas le rendu en haute précision. Le mode édition reste utilisable.',
    );
    // The viewport was asked for the preview once, then left in the editing view.
    expect(engineCalls.renderModes).toEqual(['edit', 'maquette', 'edit']);

    fireEvent.click(preview);
    expect(engineCalls.renderModes).toHaveLength(3);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    // Editing is untouched.
    expect(screen.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
      'aria-disabled',
    );
    layVoxel(0, 0);
    expect(openScene().grid.getVoxel(0, 0, 0).color).toBe(5);
  });

  test('when the preview stops working on a later frame, says so once, turns the switch off and disables it with the reason', () => {
    render(<EditorShell />);
    const preview = screen.getByRole('switch', { name: 'Aperçu maquette' });
    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'true');

    act(() => {
      engineCalls.loseMaquette('drawing-failed');
    });

    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(preview).toHaveAttribute('aria-disabled', 'true');
    expect(preview).toHaveAccessibleDescription(
      "Aperçu maquette · Indisponible : l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur",
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      "Aperçu maquette indisponible : l'aperçu a cessé de fonctionner sur cette carte graphique ou ce navigateur. Le mode édition reste utilisable.",
    );
    expect(engineCalls.renderModes).toEqual(['edit', 'maquette', 'edit']);

    fireEvent.click(preview);
    expect(engineCalls.renderModes).toHaveLength(3);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  test('while the 3D view has not started, the switch of the preview is off and disabled with the reason, and works once the view starts', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    engineCalls.viewportFailure = true;
    render(<EditorShell />);
    expect(screen.getByRole('alert')).toHaveTextContent("La vue 3D n'a pas pu démarrer.");
    const preview = screen.getByRole('switch', { name: 'Aperçu maquette' });

    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(preview).toHaveAttribute('aria-disabled', 'true');
    expect(preview).toHaveAccessibleDescription(
      "Aperçu maquette · Indisponible : la vue 3D n'a pas démarré",
    );
    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(renderModeStore.getState().mode).toBe('edit');
    // Nothing says the preview itself is at fault: it was never tried.
    expect(renderModeStore.getState().availability).toEqual({ available: true });
    expect(screen.queryByRole('status')).toBeNull();

    engineCalls.viewportFailure = false;
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(preview).not.toHaveAttribute('aria-disabled');
    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'true');
    expect(engineCalls.renderModes).toEqual(['edit', 'maquette']);
    consoleError.mockRestore();
  });

  test('a preview chosen before the 3D view failed to start shows as off while the view is down, and comes back with it', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<EditorShell />);
    const preview = screen.getByRole('switch', { name: 'Aperçu maquette' });
    fireEvent.click(preview);
    expect(preview).toHaveAttribute('aria-checked', 'true');

    // The viewport of the next scene cannot start.
    engineCalls.viewportFailure = true;
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Créer la scène' }));
    expect(screen.getByRole('alert')).toHaveTextContent("La vue 3D n'a pas pu démarrer.");
    expect(preview).toHaveAttribute('aria-checked', 'false');
    expect(preview).toHaveAttribute('aria-disabled', 'true');

    engineCalls.viewportFailure = false;
    engineCalls.renderModes = [];
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(preview).toHaveAttribute('aria-checked', 'true');
    expect(preview).not.toHaveAttribute('aria-disabled');
    expect(engineCalls.renderModes).toEqual(['maquette']);
    consoleError.mockRestore();
  });

  test('opens the shortcut help with "?" and closes it with Fermer', () => {
    render(<EditorShell />);
    fireEvent.keyDown(window, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Raccourcis' });
    expect(dialog).toHaveTextContent('Ctrl+Alt+N');
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(dialog).not.toHaveAttribute('open');
  });
});

describe('step timeline', () => {
  test('starts with one empty step, its help, and refuses a new step while it is empty', () => {
    render(<EditorShell timeline={<Timeline />} />);

    const strip = screen.getByRole('listbox', { name: 'Étapes' });
    expect(within(strip).getAllByRole('option')).toHaveLength(1);
    expect(
      within(strip).getByRole('option', { name: 'Étape 1, en cours, vide' }),
    ).toHaveAttribute('aria-selected', 'true');
    const timeline = screen.getByRole('contentinfo');
    expect(timeline).toHaveTextContent('Étape 1 / 1 · 0 voxel');
    expect(timeline).toHaveTextContent(
      "Posez des voxels : ils appartiennent à l'étape 1. N passe à l'étape suivante.",
    );
    expect(screen.getByRole('button', { name: 'Lire' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.keyDown(window, { key: 'n' });
    fireEvent.click(screen.getByRole('button', { name: 'Étape suivante' }));
    // Pressed twice, shown once.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      "L'étape en cours est vide : posez au moins un voxel avant de passer à la suivante.",
    );
  });

  test('lays voxels, adds a step with N, and counts the voxels per step', () => {
    render(<EditorShell timeline={<Timeline />} />);
    layVoxel(1, 1);
    fireEvent.keyDown(window, { key: 'n' });
    layVoxel(2, 1);
    layVoxel(3, 1);

    const strip = screen.getByRole('listbox', { name: 'Étapes' });
    expect(
      within(strip)
        .getAllByRole('option')
        .map((option) => option.getAttribute('aria-label')),
    ).toEqual(['Étape 1, 1 voxel', 'Étape 2, en cours, 2 voxels']);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Étape 2 / 2 · 3 voxels');
    expect(openScene().grid.getVoxel(2, 0, 1).step).toBe(2);
  });

  test('shows an earlier step, locks editing and says how to edit again', () => {
    render(<EditorShell timeline={<Timeline />} />);
    layVoxel(1, 1);
    fireEvent.click(screen.getByRole('button', { name: 'Étape suivante' }));
    layVoxel(2, 1);

    fireEvent.click(screen.getByRole('option', { name: 'Étape 1, 1 voxel' }));

    expect(engineCalls.maxVisibleStep).toBe(1);
    expect(
      screen.getByRole('option', { name: 'Étape 2, en cours, 1 voxel, masquée' }),
    ).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      'Étape 1 / 2 · 1 voxel · Relecture, édition bloquée',
    );
    const reason = 'Revenez à la dernière étape pour modifier la scène.';
    const add = screen.getByRole('button', { name: 'Ajouter' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveAccessibleDescription(`Ajouter · ${reason} A`);
    expect(screen.getByRole('main')).toHaveAccessibleDescription(
      expect.stringContaining(reason) as string,
    );
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Étape suivante' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    // A burst of refused clicks in the viewport shows the message once.
    act(() => {
      editingStore.getState().notifyEditRefused();
      editingStore.getState().notifyEditRefused();
    });
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(reason);

    fireEvent.click(screen.getByRole('button', { name: 'Aller à la fin' }));
    expect(add).not.toHaveAttribute('aria-disabled');
    expect(engineCalls.maxVisibleStep).not.toBe(1);
  });

  test('moves between steps with the arrows and plays or pauses with Space', () => {
    render(<EditorShell timeline={<Timeline />} />);
    layVoxel(1, 1);
    fireEvent.keyDown(window, { key: 'n' });
    layVoxel(2, 1);
    fireEvent.keyDown(window, { key: 'n' });
    layVoxel(3, 1);

    const last = screen.getByRole('option', { name: /^Étape 3,/ });
    expect(last).toHaveAttribute('tabindex', '0');
    act(() => {
      last.focus();
    });
    fireEvent.keyDown(last, { key: 'ArrowLeft' });
    expect(stepsStore.getState().viewedStep).toBe(2);
    const second = screen.getByRole('option', { name: /^Étape 2,/ });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'Home' });
    expect(stepsStore.getState().viewedStep).toBe(1);
    const first = screen.getByRole('option', { name: /^Étape 1,/ });
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(stepsStore.getState().viewedStep).toBe(1);

    fireEvent.keyDown(first, { key: ' ' });
    expect(stepsStore.getState().playing).toBe(true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter' })).toHaveAccessibleDescription(
      'Ajouter · Arrêtez la lecture pour modifier la scène. A',
    );
    fireEvent.keyDown(first, { key: ' ' });
    expect(stepsStore.getState().playing).toBe(false);
    expect(screen.getByRole('button', { name: 'Lire' })).toBeInTheDocument();
  });

  test('plays up to the last step at the chosen speed, then allows editing again', () => {
    vi.useFakeTimers();
    try {
      render(<EditorShell timeline={<Timeline />} />);
      layVoxel(1, 1);
      fireEvent.keyDown(window, { key: 'n' });
      layVoxel(2, 1);
      fireEvent.keyDown(window, { key: 'n' });
      layVoxel(3, 1);

      fireEvent.change(screen.getByRole('combobox', { name: 'Vitesse de lecture' }), {
        target: { value: '2' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Lire' }));
      expect(stepsStore.getState().viewedStep).toBe(1);
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(stepsStore.getState().viewedStep).toBe(2);
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(stepsStore.getState()).toMatchObject({ viewedStep: 3, playing: false });
      expect(screen.getByRole('button', { name: 'Ajouter' })).not.toHaveAttribute(
        'aria-disabled',
      );
      expect(
        screen.getByText('Lecture terminée : toutes les étapes sont affichées.'),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test('lists the step shortcuts in the help', () => {
    render(<EditorShell timeline={<Timeline />} />);
    fireEvent.keyDown(window, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Raccourcis' });
    expect(dialog).toHaveTextContent('Espace (frise)');
    expect(dialog).toHaveTextContent("Passer à l'étape suivante");
  });
});
