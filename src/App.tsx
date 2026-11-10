/**
 * Root component of the editor. For now it shows the 3D viewport full screen with a
 * hard-coded demonstration scene, editable with the mouse and the keyboard shortcuts of
 * the tools; the editor shell replaces this provisional wiring later.
 * Importing the design tokens here makes them available to every component.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import './styles/tokens.css';
import './App.css';
import {
  attachEditingController,
  attachEditingShortcuts,
  editingStore,
} from './features/editing';
import { createScene, type Scene } from './features/scene';
import { Viewport, type ViewportEngine } from './features/viewport';

// Color indexes of the default palette used by the demonstration scene.
const DEMO_GRASS = 97;
const DEMO_WALL = 3;
const DEMO_ROOF = 22;
const DEMO_TRUNK = 39;
const DEMO_LEAVES = 99;

/**
 * Builds the demonstration scene: a small house and a tree on a lawn, in a 32³ grid,
 * spread over four build steps (lawn, walls, roof, tree).
 *
 * @returns The scene, with its step counters on the last step.
 */
function createDemoScene(): Scene {
  const scene = createScene({ x: 32, y: 32, z: 32 });
  const { grid } = scene;

  for (let x = 6; x <= 25; x += 1) {
    for (let z = 6; z <= 25; z += 1) grid.setVoxel(x, 0, z, DEMO_GRASS, 1);
  }

  for (let y = 1; y <= 6; y += 1) {
    for (let x = 10; x <= 21; x += 1) {
      for (let z = 11; z <= 20; z += 1) {
        const isWall = x === 10 || x === 21 || z === 11 || z === 20;
        const isDoorway = z === 20 && (x === 15 || x === 16) && y <= 4;
        if (isWall && !isDoorway) grid.setVoxel(x, y, z, DEMO_WALL, 2);
      }
    }
  }

  for (let layer = 0; layer < 5; layer += 1) {
    for (let x = 9 + layer; x <= 22 - layer; x += 1) {
      for (let z = 10 + layer; z <= 21 - layer; z += 1) {
        grid.setVoxel(x, 7 + layer, z, DEMO_ROOF, 3);
      }
    }
  }

  for (let y = 1; y <= 4; y += 1) grid.setVoxel(8, y, 23, DEMO_TRUNK, 4);
  for (let x = 7; x <= 9; x += 1) {
    for (let y = 5; y <= 7; y += 1) {
      for (let z = 22; z <= 24; z += 1) grid.setVoxel(x, y, z, DEMO_LEAVES, 4);
    }
  }

  scene.stepCount = 4;
  scene.currentStep = 4;
  return scene;
}

/**
 * Renders the application root: the viewport, full screen, on the demonstration scene.
 * The left mouse button drives the active tool (A: add, E: remove, P: paint), Ctrl+Z
 * undoes and Ctrl+Shift+Z or Ctrl+Y redoes.
 *
 * @returns The page shown until the editor shell exists.
 */
export function App() {
  const [scene] = useState(createDemoScene);
  const detachController = useRef<(() => void) | null>(null);

  // Stable identity: the viewport recreates its engine when this callback changes.
  const connectEditingTools = useCallback((engine: ViewportEngine | null) => {
    detachController.current?.();
    detachController.current = engine === null ? null : attachEditingController(engine);
  }, []);

  useEffect(() => {
    editingStore.getState().openScene(scene);
    const detachShortcuts = attachEditingShortcuts();
    return () => {
      detachShortcuts();
      editingStore.getState().closeScene();
    };
  }, [scene]);

  return (
    <main className="app">
      <Viewport scene={scene} onEngineChange={connectEditingTools} />
    </main>
  );
}
