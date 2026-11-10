/**
 * React mount point of the 3D viewport: a canvas driven by `ViewportEngine`, or a
 * message when the browser has no WebGL 2. Holds no rendering logic; it hands the engine
 * to its parent so that other features (editing tools) can drive it.
 */
import { useEffect, useRef, useState } from 'react';

import type { Scene } from '../scene';

import './viewport.css';
import { ViewportEngine } from './viewport-engine';
import { isWebGL2Available } from './webgl-support';

/** Props of {@link Viewport}. */
export interface ViewportProps {
  /**
   * Scene to display. The engine is created for this object: pass a new scene object to
   * show another scene, keep the same one across renders otherwise.
   */
  readonly scene: Scene;
  /**
   * Called with the engine once it is created, and with `null` just before it is disposed
   * of (unmount or new scene). Never called when WebGL 2 is unavailable. Pass a stable
   * function (`useCallback` or module level): a new function identity recreates the engine.
   */
  readonly onEngineChange?: (engine: ViewportEngine | null) => void;
}

/**
 * Shows a scene in 3D, filling its parent element, with an orbit camera. The canvas,
 * named "Vue 3D" for screen readers, can take the keyboard focus (Tab or click) so that
 * the camera keys of the engine work.
 * Creates the engine when mounted, keeps it sized to the element, and disposes of it
 * when unmounted or when the scene object changes.
 *
 * @param props - See {@link ViewportProps}.
 * @returns The viewport, or a message in French when WebGL 2 is unavailable.
 */
export function Viewport({ scene, onEngineChange }: ViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglAvailable] = useState(isWebGL2Available);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (container === null || canvas === null) return;

    const engine = new ViewportEngine(canvas, scene);
    const resizeObserver = new ResizeObserver(() => {
      engine.resize(container.clientWidth, container.clientHeight);
    });
    resizeObserver.observe(container);
    onEngineChange?.(engine);

    return () => {
      onEngineChange?.(null);
      resizeObserver.disconnect();
      engine.dispose();
    };
  }, [scene, onEngineChange]);

  if (!webglAvailable) {
    return (
      <div className="viewport viewport--unavailable" role="alert">
        <p className="viewport__message">
          Ce navigateur ne peut pas afficher la 3D (WebGL 2 désactivé ou absent). Essayez
          une version récente de Chrome, Firefox ou Edge.
        </p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="viewport">
      {/* Focusable: the camera keys only act while the canvas has the focus. */}
      <canvas
        ref={canvasRef}
        className="viewport__canvas"
        tabIndex={0}
        aria-label="Vue 3D"
      />
    </div>
  );
}
