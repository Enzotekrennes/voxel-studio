/**
 * Measurement probe of the performance run, injected into the page before the
 * application starts. It observes the application from outside, by wrapping browser
 * functions (animation frames, WebGL draw calls, timers, IndexedDB writes, downloads) and
 * by listening to input events before the application does. The production build is
 * measured as shipped: it holds no measurement code.
 * Exposes `installProbe`, to pass to `page.addInitScript`, and the types of what it
 * records in `window.__perfProbe`. Not a test file.
 */

/** One animation frame callback run by the page. */
export interface FrameSample {
  /** When the callback started, in milliseconds on the `performance.now()` clock. */
  readonly start: number;
  /** When the callback ended; in GPU-synchronous mode, when the GPU had drawn the frame. */
  readonly end: number;
  /** Number of WebGL draw calls issued by the callback; 0 when it drew nothing. */
  readonly draws: number;
  /** Number of triangles submitted by those draw calls. */
  readonly triangles: number;
}

/** One timer callback run by the page. */
export interface TimeoutSample {
  /** Delay the timer was set with, in milliseconds. */
  readonly delay: number;
  /** When the callback started. */
  readonly start: number;
  /** How long the callback ran, in milliseconds. */
  readonly duration: number;
}

/** One write to an IndexedDB object store. */
export interface DatabaseWriteSample {
  /** When `put` was called. */
  readonly start: number;
  /** When the browser reported the write as done; `null` while it is pending. */
  end: number | null;
}

/** Everything the probe records, readable from the tests with `page.evaluate`. */
export interface PerfProbe {
  /** Animation frame callbacks since the last reset, oldest first. */
  frames: FrameSample[];
  /** Time at which the last event of each type reached the window, before any handler. */
  inputs: Record<string, number>;
  /**
   * Time at which the page was free again after the last event of each type: its
   * handlers and the work they did at once have run. Taken when the next task of the
   * page starts, a frame or a message the probe posts to itself, whichever comes first.
   */
  handled: Record<string, number>;
  /** Timer callbacks since the last reset. */
  timeouts: TimeoutSample[];
  /** IndexedDB writes since the last reset. */
  databaseWrites: DatabaseWriteSample[];
  /** Times at which a download link was clicked by the page. */
  downloads: number[];
  /** Times of a free-running frame ticker, while `ticking`; gaps show a blocked page. */
  ticks: number[];
  /** Whether the frame ticker runs. */
  ticking: boolean;
  /**
   * When `true`, each frame that drew something waits for the GPU to finish it (by
   * reading one pixel back), so that `FrameSample.end` includes the GPU time.
   */
  syncGpu: boolean;
  /** WebGL context of the application, once it has created it. */
  gl: WebGL2RenderingContext | null;
}

declare global {
  interface Window {
    /** Measurement probe installed by the performance run; absent otherwise. */
    __perfProbe: PerfProbe;
  }
}

/**
 * Installs the probe in the current page. Must run before the application scripts, and
 * is serialized to do so: it cannot use anything defined outside its own body.
 *
 * @remarks Replaces `requestAnimationFrame`, `setTimeout`, the WebGL 2 draw functions,
 *   `HTMLCanvasElement.getContext`, `IDBObjectStore.put` and `HTMLAnchorElement.click`
 *   by wrappers that record and then call the original, and adds capturing listeners for
 *   pointer, click, key and change events on the window.
 */
export function installProbe(): void {
  const probe: PerfProbe = {
    frames: [],
    inputs: {},
    handled: {},
    timeouts: [],
    databaseWrites: [],
    downloads: [],
    ticks: [],
    ticking: false,
    syncGpu: false,
    gl: null,
  };
  window.__perfProbe = probe;

  /** WebGL primitive mode of a triangle list. */
  const TRIANGLES = 4;
  let draws = 0;
  let triangles = 0;

  /**
   * Replaces a method by a wrapper that can rewrite its arguments before the call and
   * see its result after it.
   */
  const intercept = (
    target: object,
    name: string,
    hooks: {
      before?: (args: unknown[]) => unknown[];
      after?: (result: unknown) => void;
    },
  ): void => {
    const original: unknown = Reflect.get(target, name);
    if (typeof original !== 'function') return;
    Reflect.set(target, name, function (this: unknown, ...args: unknown[]): unknown {
      const result: unknown = Reflect.apply(original, this, hooks.before?.(args) ?? args);
      hooks.after?.(result);
      return result;
    });
  };

  /** Counts one draw call of `count` vertices, repeated `instances` times. */
  const countDraw = (mode: unknown, count: unknown, instances: unknown): void => {
    draws += 1;
    if (mode === TRIANGLES && typeof count === 'number') {
      triangles += (count / 3) * (typeof instances === 'number' ? instances : 1);
    }
  };
  const context = WebGL2RenderingContext.prototype;
  intercept(context, 'drawElements', {
    before: (args) => {
      countDraw(args[0], args[1], 1);
      return args;
    },
  });
  intercept(context, 'drawArrays', {
    before: (args) => {
      countDraw(args[0], args[2], 1);
      return args;
    },
  });
  intercept(context, 'drawElementsInstanced', {
    before: (args) => {
      countDraw(args[0], args[1], args[4]);
      return args;
    },
  });
  intercept(context, 'drawArraysInstanced', {
    before: (args) => {
      countDraw(args[0], args[2], args[3]);
      return args;
    },
  });
  intercept(HTMLCanvasElement.prototype, 'getContext', {
    after: (result) => {
      if (result instanceof WebGL2RenderingContext) probe.gl = result;
    },
  });

  // Kept before `requestAnimationFrame` is wrapped: the ticker is not a frame of the page.
  const requestFrame = window.requestAnimationFrame.bind(window);
  /** Event types whose handlers may still be running. */
  const awaited = new Set<string>();
  /** Records that the page is free again, for every event that was being handled. */
  const markHandled = (): void => {
    if (awaited.size === 0) return;
    const now = performance.now();
    for (const type of awaited) probe.handled[type] = now;
    awaited.clear();
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = markHandled;

  const pixel = new Uint8Array(4);
  intercept(window, 'requestAnimationFrame', {
    before: ([callback, ...rest]) => [
      (time: number): void => {
        markHandled();
        const start = performance.now();
        draws = 0;
        triangles = 0;
        if (typeof callback === 'function') Reflect.apply(callback, window, [time]);
        if (probe.syncGpu && draws > 0 && probe.gl !== null) {
          // Reading a pixel back returns only once the GPU has drawn the frame.
          probe.gl.readPixels(0, 0, 1, 1, probe.gl.RGBA, probe.gl.UNSIGNED_BYTE, pixel);
        }
        probe.frames.push({ start, end: performance.now(), draws, triangles });
      },
      ...rest,
    ],
  });

  intercept(window, 'setTimeout', {
    before: ([callback, delay, ...rest]) => [
      (...args: unknown[]): void => {
        const start = performance.now();
        if (typeof callback === 'function') Reflect.apply(callback, window, args);
        probe.timeouts.push({
          delay: typeof delay === 'number' ? delay : 0,
          start,
          duration: performance.now() - start,
        });
      },
      delay,
      ...rest,
    ],
  });

  intercept(IDBObjectStore.prototype, 'put', {
    after: (result) => {
      if (!(result instanceof IDBRequest)) return;
      const sample: DatabaseWriteSample = { start: performance.now(), end: null };
      probe.databaseWrites.push(sample);
      result.transaction?.addEventListener('complete', () => {
        sample.end = performance.now();
      });
    },
  });

  intercept(HTMLAnchorElement.prototype, 'click', {
    before: (args) => {
      probe.downloads.push(performance.now());
      return args;
    },
  });

  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'change']) {
    window.addEventListener(
      type,
      () => {
        probe.inputs[type] = performance.now();
        // The message is delivered after the handlers of the event have returned.
        awaited.add(type);
        channel.port2.postMessage(null);
      },
      { capture: true },
    );
  }

  const tick = (): void => {
    markHandled();
    if (probe.ticking) probe.ticks.push(performance.now());
    requestFrame(tick);
  };
  requestFrame(tick);
}
