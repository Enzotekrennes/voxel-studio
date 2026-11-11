/**
 * Performance run of scenario F7: loads the 200 000-voxel benchmark scene in the
 * production build and measures, in Chromium with hardware acceleration, the frame rate
 * while orbiting, the time between an edit and the frame that shows it, the replay, the
 * box, fill and undo of large edits, the automatic save, the `.glb` export and the
 * memory used. The same scene is then measured in the maquette preview of F9: switching
 * to the preview, orbiting, laying a voxel and capturing a PNG image. Results are
 * printed and written to `perf-results/<label>/`, with a screenshot of each render mode.
 *
 * Not part of `pnpm e2e`: run it with `pnpm perf` (see `e2e/perf.config.ts`).
 *
 * The page is measured from outside (see `perf-probe.ts`). The scene is loaded through
 * "Ouvrir", as a project file generated here, and edited with real pointer events aimed
 * by recomputing the start camera of the viewport, so the build under test contains no
 * hook for the measurements.
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  expect,
  test,
  type Browser,
  type BrowserType,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

import { resolveBoxEdits } from '../src/features/editing/box';
import { resolveFillEdits } from '../src/features/editing/fill';
import { castRay, type RayHit } from '../src/features/editing/ray';
import { meshSteps } from '../src/features/formats/greedy/greedy-mesher';
import {
  CommandHistory,
  EMPTY_COLOR,
  createCommand,
  type ChunkCoord,
  type Command,
  type Scene,
  type Vec3,
} from '../src/features/scene';
import {
  BENCHMARK_BEDROCK_COLOR,
  BENCHMARK_CLEARING,
  BENCHMARK_VOXEL_COUNT,
  createBenchmarkScene,
} from '../src/features/scene/benchmark-scene';
import { countVoxelsByStep } from '../src/features/steps/step-counts';
import { serializeProject } from '../src/features/storage/project-file';
import { meshChunk } from '../src/features/viewport/chunk-mesher';
import { pointerRay } from '../src/features/viewport/pointer-ray';
import {
  CAMERA_FOV_DEGREES,
  CAMERA_MAX_DISTANCE_FACTOR,
  CAMERA_NEAR,
  CAMERA_START_AZIMUTH_DEGREES,
  CAMERA_START_DISTANCE_FACTOR,
  CAMERA_START_ELEVATION_DEGREES,
  CAMERA_TARGET_HEIGHT_FACTOR,
  TABLE_SIZE_FACTOR,
} from '../src/features/viewport/render-config';

import { installProbe, type FrameSample } from './perf-probe';
import type { PagePoint } from './support';

/** F7: lowest frame rate accepted while orbiting, in frames per second. */
const MIN_ORBIT_FPS = 50;

/** F7: longest time accepted between adding or removing a voxel and its frame, in ms. */
const MAX_EDIT_LATENCY_MS = 50;

/** F7: longest `.glb` export accepted, in milliseconds. */
const MAX_EXPORT_MS = 10_000;

/** Maquette preview: longest switch from the editing view accepted, in milliseconds. */
const MAX_PREVIEW_SWITCH_MS = 2000;

/** Maquette preview: lowest frame rate accepted while orbiting, in frames per second. */
const MIN_PREVIEW_ORBIT_FPS = 30;

/** Maquette preview: longest time accepted between laying a voxel and its frame, in ms. */
const MAX_PREVIEW_EDIT_LATENCY_MS = 150;

/** Longest PNG capture at the size of the viewport accepted, in milliseconds. */
const MAX_CAPTURE_MS = 3000;

/** Name of the project that removes the frame rate cap; see `perf.config.ts`. */
const UNCAPPED_PROJECT = 'gpu-uncapped';

/** Number of voxels added, then removed, one click each, to time single edits. */
const EDIT_SAMPLE_COUNT = 12;

/** Number of gestures timed at their release; the median is reported. */
const GESTURE_SAMPLE_COUNT = 5;

/** How long each orbit measurement lasts, in milliseconds. */
const ORBIT_DURATION_MS = 5000;

/**
 * Window sizes the orbit is measured at: the size of the end-to-end tests, and a
 * 2560 × 1440 screen, where the canvas has about four times as many pixels to fill.
 */
const ORBIT_WINDOW_SIZES = [
  { width: 1280, height: 800 },
  { width: 2560, height: 1440 },
] as const;

/** Time left to the page to finish drawing before a measurement starts, in ms. */
const SETTLE_MS = 250;

/**
 * Time after an edit by which the automatic save has run, in milliseconds: its delay
 * (under a second) plus the write itself.
 */
const AUTOSAVE_WAIT_MS = 2500;

/** One measured value. */
interface Measure {
  /** What was measured, in French like the report it goes to. */
  readonly label: string;
  /** The value, rounded for display. */
  readonly value: number;
  /** Unit of the value. */
  readonly unit: string;
  /** Threshold of F7 the value is held to, in words; absent when there is none. */
  readonly threshold?: string;
}

/** What one measured interaction cost. */
interface Latency {
  /** From the input event to the end of the first frame that drew after it, in ms. */
  readonly toFrame: number;
  /** Time the handlers of the input event kept the page busy, in ms. */
  readonly handling: number;
}

/** The benchmark scene, built once: tests read it to aim the pointer. */
const benchmark = createBenchmarkScene();

/** Rounds to one decimal place. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Middle value of a list of numbers; 0 for an empty list. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * Rebuilds the camera the viewport starts with, from the same settings.
 *
 * @param size - Size of the scene in voxels.
 * @param aspect - Width of the canvas divided by its height.
 * @returns The camera, matrices up to date. Valid until the camera of the page moves.
 */
function startCamera(size: Vec3, aspect: number): PerspectiveCamera {
  const largestSide = Math.max(size.x, size.y, size.z);
  const camera = new PerspectiveCamera(
    CAMERA_FOV_DEGREES,
    aspect,
    CAMERA_NEAR,
    largestSide * (TABLE_SIZE_FACTOR + CAMERA_MAX_DISTANCE_FACTOR),
  );
  const azimuth = MathUtils.degToRad(CAMERA_START_AZIMUTH_DEGREES);
  const elevation = MathUtils.degToRad(CAMERA_START_ELEVATION_DEGREES);
  const distance = largestSide * CAMERA_START_DISTANCE_FACTOR;
  const target = new Vector3(
    size.x / 2,
    size.y * CAMERA_TARGET_HEIGHT_FACTOR,
    size.z / 2,
  );
  camera.position.set(
    target.x + distance * Math.sin(azimuth) * Math.cos(elevation),
    target.y + distance * Math.sin(elevation),
    target.z + distance * Math.cos(azimuth) * Math.cos(elevation),
  );
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}

/** Aims the pointer at points of the benchmark scene, for the start camera. */
class Aim {
  private readonly camera: PerspectiveCamera;
  private readonly bounds: {
    left: number;
    top: number;
    width: number;
    height: number;
  };

  /**
   * @param box - Rectangle of the canvas on the page, from `Locator.boundingBox`.
   * @param box.x - Left edge, in CSS pixels.
   * @param box.y - Top edge, in CSS pixels.
   * @param box.width - Displayed width, in CSS pixels.
   * @param box.height - Displayed height, in CSS pixels.
   */
  constructor(box: { x: number; y: number; width: number; height: number }) {
    this.bounds = { left: box.x, top: box.y, width: box.width, height: box.height };
    this.camera = startCamera(benchmark.grid.size, box.width / box.height);
  }

  /**
   * Gives the point of the page where a point of the scene appears.
   *
   * @param x - Scene x, in voxels.
   * @param y - Scene y, in voxels.
   * @param z - Scene z, in voxels.
   * @returns The page position, in CSS pixels.
   */
  project(x: number, y: number, z: number): PagePoint {
    const ndc = new Vector3(x, y, z).project(this.camera);
    return {
      x: this.bounds.left + ((ndc.x + 1) / 2) * this.bounds.width,
      y: this.bounds.top + ((1 - ndc.y) / 2) * this.bounds.height,
    };
  }

  /**
   * Computes what a click at a point of the page reaches in the benchmark scene, with
   * the picking code of the application.
   *
   * @param point - Page position, in CSS pixels.
   * @returns The hit, or `null` when the ray reaches nothing.
   */
  pick(point: PagePoint): RayHit | null {
    const ray = pointerRay(this.camera, this.bounds, point.x, point.y);
    return ray === null ? null : castRay(benchmark.grid, ray.origin, ray.direction);
  }

  /**
   * Finds where to click to reach the top face of the highest voxel of a column.
   *
   * @param x - Column x.
   * @param z - Column z.
   * @returns The page position of the middle of that face, or `null` when another voxel
   *   hides it from the start camera.
   */
  columnTop(x: number, z: number): PagePoint | null {
    let top = 0;
    while (benchmark.grid.getColor(x, top, z) !== EMPTY_COLOR) top += 1;
    const point = this.project(x + 0.5, top, z + 0.5);
    const hit = this.pick(point);
    const reached =
      hit?.kind === 'voxel' &&
      hit.normal.y === 1 &&
      hit.voxel.x === x &&
      hit.voxel.y === top - 1 &&
      hit.voxel.z === z;
    return reached ? point : null;
  }
}

/**
 * Starts a browser of its own for a measurement that must find nothing ready: the
 * browser of the run keeps the shaders compiled by the earlier tests, which hides the
 * cost of the first use of the maquette preview.
 *
 * @param browserType - Kind of browser of the run, from the `playwright` fixture.
 * @param testInfo - Test being run; its project gives the launch options (hardware
 *   acceleration), the window size and the address of the application.
 * @returns The browser, to close at the end of the test, and a page of it.
 */
async function launchFreshBrowser(
  browserType: BrowserType,
  testInfo: TestInfo,
): Promise<{ browser: Browser; page: Page }> {
  const { launchOptions, viewport, baseURL } = testInfo.project.use;
  const browser = await browserType.launch(launchOptions);
  const page = await browser.newPage({ viewport, baseURL });
  return { browser, page };
}

/**
 * Opens the editor with the probe installed and waits for its first frame.
 *
 * @param page - Page of the test.
 * @returns The canvas of the viewport.
 */
async function openInstrumentedEditor(page: Page): Promise<Locator> {
  await page.addInitScript(installProbe);
  await page.goto('/');
  await page.waitForFunction(() =>
    window.__perfProbe.frames.some((frame) => frame.draws > 0),
  );
  return page.locator('canvas');
}

/** Lets the page finish what it is drawing, then forgets what the probe recorded. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(SETTLE_MS);
  await page.evaluate(() => {
    const probe = window.__perfProbe;
    probe.frames = [];
    probe.inputs = {};
    probe.handled = {};
  });
}

/**
 * Measures one interaction: the time from its input event to the end of the first frame
 * drawn after it, GPU work included.
 *
 * @param page - Page of the test.
 * @param eventType - Type of the DOM event that starts the work (`pointerdown`,
 *   `pointerup`, `click`, `keydown` or `change`); when the interaction sends several,
 *   the last one counts.
 * @param interact - Performs the interaction.
 * @param minTriangles - Only a frame drawing at least this many triangles counts; 0 by
 *   default.
 * @returns The latency of the interaction.
 */
async function measure(
  page: Page,
  eventType: string,
  interact: () => Promise<void>,
  minTriangles = 0,
): Promise<Latency> {
  await settle(page);
  await page.evaluate(() => {
    window.__perfProbe.syncGpu = true;
  });
  await interact();
  const handle = await page.waitForFunction(
    ({ type, triangles }) => {
      const probe = window.__perfProbe;
      const input = probe.inputs[type];
      const handled = probe.handled[type];
      if (input === undefined || handled === undefined) return null;
      const frame = probe.frames.find(
        (candidate) =>
          candidate.draws > 0 &&
          candidate.start >= input &&
          candidate.triangles >= triangles,
      );
      if (frame === undefined) return null;
      return { toFrame: frame.end - input, handling: handled - input };
    },
    { type: eventType, triangles: minTriangles },
  );
  const latency = await handle.jsonValue();
  await page.evaluate(() => {
    window.__perfProbe.syncGpu = false;
  });
  if (latency === null) throw new Error(`No frame followed the ${eventType} event.`);
  return latency;
}

/**
 * Loads the benchmark scene through "Ouvrir" and waits until it is drawn.
 *
 * @param page - Page of the test, with the instrumented editor open.
 * @returns The time from the choice of the file to the first frame showing the scene:
 *   reading and validating the file, meshing every chunk, sending the buffers to the GPU
 *   and drawing.
 */
async function openBenchmarkScene(page: Page): Promise<Latency> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Ouvrir' }).click();
  const chooser = await choosing;
  const latency = await measure(
    page,
    'change',
    () =>
      chooser.setFiles({
        name: 'scene-de-mesure.voxstudio',
        mimeType: 'application/json',
        buffer: Buffer.from(serializeProject(benchmark)),
      }),
    // Far more than the empty scene draws (table, grid, cursor).
    10_000,
  );
  await expectVoxelCount(page, BENCHMARK_VOXEL_COUNT);
  return latency;
}

/** Checks the number of voxels shown by the status line of the timeline. */
async function expectVoxelCount(page: Page, count: number): Promise<void> {
  // French number format: groups of three digits separated by a narrow space.
  const digits = String(count).replace(/\B(?=(\d{3})+$)/g, '\\s');
  await expect(page.getByRole('contentinfo')).toContainText(
    new RegExp(`· ${digits} voxels`),
  );
}

/**
 * Reads the JavaScript memory of the page after a garbage collection.
 *
 * @param page - Page of the test.
 * @returns The used heap and the memory of typed arrays held by the page, in megabytes.
 */
async function readMemory(page: Page): Promise<{ heap: number; buffers: number }> {
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.collectGarbage');
  const usage = await session.send('Runtime.getHeapUsage');
  await session.detach();
  const megabyte = 1024 * 1024;
  return {
    heap: usage.usedSize / megabyte,
    buffers: usage.backingStorageSize / megabyte,
  };
}

/**
 * Orbits the camera by one keyboard step per frame and records the frames drawn.
 *
 * @param page - Page of the test, with the scene shown.
 * @param syncGpu - Whether each frame waits for the GPU, to time a whole frame.
 * @returns The frames that drew something, oldest first.
 */
async function orbit(page: Page, syncGpu: boolean): Promise<FrameSample[]> {
  await settle(page);
  return page.evaluate(
    async ({ duration, sync }) => {
      const probe = window.__perfProbe;
      const canvas = document.querySelector('canvas');
      if (canvas === null) throw new Error('The viewport canvas is missing.');
      probe.syncGpu = sync;
      probe.frames = [];
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const step = (): void => {
          if (performance.now() - start >= duration) {
            resolve();
            return;
          }
          canvas.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
          );
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      probe.syncGpu = false;
      return probe.frames.filter((frame) => frame.draws > 0);
    },
    { duration: ORBIT_DURATION_MS, sync: syncGpu },
  );
}

/**
 * Prints the measures of a test and writes them to
 * `perf-results/<label>/<project>-<name>.json`.
 *
 * @param project - Name of the Playwright project the test ran in.
 * @param name - Short name of the group of measures.
 * @param renderer - WebGL renderer reported by the browser.
 * @param measures - Measures to report.
 */
async function report(
  project: string,
  name: string,
  renderer: string,
  measures: readonly Measure[],
): Promise<void> {
  const label = process.env.PERF_LABEL ?? 'latest';
  const directory = path.join('perf-results', label);
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, `${project}-${name}.json`),
    `${JSON.stringify({ label, project, renderer, measures }, null, 2)}\n`,
  );
  console.log(`\n[${label}] ${project} / ${name} — ${renderer}`);
  for (const { label: text, value, unit, threshold } of measures) {
    const limit = threshold === undefined ? '' : `  (seuil : ${threshold})`;
    console.log(`  ${text.padEnd(64)} ${String(value).padStart(10)} ${unit}${limit}`);
  }
}

/**
 * Finds where to click to lay single voxels on the benchmark scene: the tops of
 * `EDIT_SAMPLE_COUNT` columns the start camera sees. The first place is on the corner
 * of four chunks: the costliest single edit.
 *
 * @param aim - Aiming helper of the canvas.
 * @returns The page positions.
 */
function findEditPlaces(aim: Aim): PagePoint[] {
  const places: PagePoint[] = [];
  for (
    let z = 64;
    z < benchmark.grid.size.z && places.length < EDIT_SAMPLE_COUNT;
    z += 7
  ) {
    for (
      let x = 64;
      x < benchmark.grid.size.x && places.length < EDIT_SAMPLE_COUNT;
      x += 9
    ) {
      const place = aim.columnTop(x, z);
      if (place !== null) places.push(place);
    }
  }
  expect(places).toHaveLength(EDIT_SAMPLE_COUNT);
  return places;
}

/**
 * Summarizes the frames of an orbit as frame rates and frame times.
 *
 * @param frames - Frames drawn while orbiting freely, oldest first.
 * @param synced - Frames drawn while each one waited for the GPU.
 * @returns The mean frame rate, the frame rate of the slowest 1 % of the frames, the
 *   median time the page spent on a frame and the median time of a whole frame, GPU
 *   included, in milliseconds.
 */
function summarizeOrbit(
  frames: readonly FrameSample[],
  synced: readonly FrameSample[],
): { fps: number; onePercentLow: number; cpu: number; whole: number } {
  const starts = frames.map((frame) => frame.start);
  const intervals = starts.slice(1).map((start, index) => start - (starts[index] ?? 0));
  const elapsed = (starts.at(-1) ?? 0) - (starts[0] ?? 0);
  const slowest = [...intervals].sort((a, b) => b - a);
  return {
    fps: ((frames.length - 1) * 1000) / elapsed,
    onePercentLow: 1000 / (slowest[Math.floor(intervals.length / 100)] ?? 1),
    cpu: median(frames.map((frame) => frame.end - frame.start)),
    whole: median(synced.map((frame) => frame.end - frame.start)),
  };
}

/**
 * Shows the maquette preview with the switch of the top bar and measures the switch.
 *
 * @param page - Page of the test, in the editing view.
 * @returns The time from the click to the end of the first frame of the preview, and
 *   the time the click kept the page busy (creating the passes of the preview and
 *   compiling their shaders, the first time).
 */
async function showPreview(page: Page): Promise<Latency> {
  const toggle = page.getByRole('switch', { name: 'Aperçu maquette' });
  const latency = await measure(page, 'click', () => toggle.click());
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  return latency;
}

/**
 * Saves a screenshot of the page next to the results of the run.
 *
 * @param page - Page of the test.
 * @param name - File name, without extension.
 */
async function saveScreenshot(page: Page, name: string): Promise<void> {
  const directory = path.join('perf-results', process.env.PERF_LABEL ?? 'latest');
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, `${name}.png`) });
}

/** Reads the WebGL renderer the application draws with, as reported by the browser. */
async function readRenderer(page: Page): Promise<string> {
  return page.evaluate(() => {
    const { gl } = window.__perfProbe;
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl === null || info === null || info === undefined) return 'unknown';
    return String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  });
}

/** Number of timed runs of a computation; the median is reported. */
const TIMED_RUNS = 5;

/**
 * Times a synchronous computation that can be repeated.
 *
 * @param run - Computation to time; it must leave things as it found them.
 * @returns The median duration of `TIMED_RUNS` runs, in milliseconds, after one run that
 *   is not counted (the engine compiles the code on first use).
 */
function time(run: () => unknown): number {
  run();
  const durations: number[] = [];
  for (let attempt = 0; attempt < TIMED_RUNS; attempt += 1) {
    const start = performance.now();
    run();
    durations.push(performance.now() - start);
  }
  return median(durations);
}

test('orbit of the 200 000-voxel scene', async ({ page }, testInfo) => {
  await openInstrumentedEditor(page);
  await openBenchmarkScene(page);
  const renderer = await readRenderer(page);
  const capped = testInfo.project.name !== UNCAPPED_PROJECT;
  const measures: Measure[] = [];

  for (const size of ORBIT_WINDOW_SIZES) {
    await page.setViewportSize(size);
    const sizeLabel = `${String(size.width)} × ${String(size.height)}`;

    const frames = await orbit(page, false);
    const { fps, onePercentLow, cpu, whole } = summarizeOrbit(
      frames,
      await orbit(page, true),
    );

    measures.push(
      {
        label: `Orbite ${sizeLabel} : images/s${capped ? '' : ' (sans plafond)'}`,
        value: round(fps),
        unit: 'img/s',
        threshold: `≥ ${String(MIN_ORBIT_FPS)}`,
      },
      {
        label: `Orbite ${sizeLabel} : images/s, 1 % les plus lentes`,
        value: round(onePercentLow),
        unit: 'img/s',
      },
      {
        label: `Orbite ${sizeLabel} : temps processeur d'une image (médiane)`,
        value: round(cpu),
        unit: 'ms',
      },
      {
        label: `Orbite ${sizeLabel} : image complète, GPU attendu (médiane)`,
        value: round(whole),
        unit: 'ms',
      },
    );
    if (size === ORBIT_WINDOW_SIZES[0]) {
      const last = frames.at(-1);
      measures.push(
        { label: 'Triangles par image', value: last?.triangles ?? 0, unit: '' },
        { label: 'Appels de dessin par image', value: last?.draws ?? 0, unit: '' },
      );
    }
    expect.soft(fps, `orbit at ${sizeLabel}`).toBeGreaterThanOrEqual(MIN_ORBIT_FPS);
  }

  await report(testInfo.project.name, 'orbit', renderer, measures);
});

test('editing, replay, save and export of the 200 000-voxel scene', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === UNCAPPED_PROJECT,
    'Measured once, with the frame rate cap of a real screen.',
  );
  const canvas = await openInstrumentedEditor(page);
  const measures: Measure[] = [];

  const opening = await openBenchmarkScene(page);
  const renderer = await readRenderer(page);
  measures.push({
    label: 'Ouverture du fichier → première image (maillage complet inclus)',
    value: round(opening.toFrame),
    unit: 'ms',
  });
  const loaded = await readMemory(page);
  measures.push(
    { label: 'Mémoire JS après chargement (tas)', value: round(loaded.heap), unit: 'Mo' },
    {
      label: 'Mémoire JS après chargement (tableaux typés)',
      value: round(loaded.buffers),
      unit: 'Mo',
    },
  );

  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  const aim = new Aim(box);

  // Single voxels, added then removed at the same places, so the scene ends unchanged.
  const places = findEditPlaces(aim);

  for (const [key, verb] of [
    ['a', "Pose d'un voxel"],
    ['e', "Suppression d'un voxel"],
  ] as const) {
    await page.keyboard.press(key);
    const latencies: Latency[] = [];
    for (const place of places) {
      await page.mouse.move(place.x, place.y);
      latencies.push(await measure(page, 'pointerdown', () => page.mouse.down()));
      await page.mouse.up();
    }
    const toFrame = latencies.map((latency) => latency.toFrame);
    measures.push(
      {
        label: `${verb} → image affichée (médiane)`,
        value: round(median(toFrame)),
        unit: 'ms',
        threshold: `< ${String(MAX_EDIT_LATENCY_MS)}`,
      },
      {
        label: `${verb} → image affichée (maximum)`,
        value: round(Math.max(...toFrame)),
        unit: 'ms',
        threshold: `< ${String(MAX_EDIT_LATENCY_MS)}`,
      },
    );
    expect.soft(Math.max(...toFrame), verb).toBeLessThan(MAX_EDIT_LATENCY_MS);
    await expectVoxelCount(
      page,
      BENCHMARK_VOXEL_COUNT + (key === 'a' ? EDIT_SAMPLE_COUNT : 0),
    );
  }

  // The release of the button records the command: history, recount of the timeline.
  await page.keyboard.press('a');
  const releases: number[] = [];
  for (const place of places.slice(0, GESTURE_SAMPLE_COUNT)) {
    await page.mouse.move(place.x, place.y);
    await page.mouse.down();
    const release = await measure(page, 'pointerup', () => page.mouse.up());
    releases.push(release.handling);
    await page.keyboard.press('Control+z');
  }
  measures.push({
    label: 'Fin du geste (commande, recomptage de la frise) : page occupée',
    value: round(median(releases)),
    unit: 'ms',
  });
  await expectVoxelCount(page, BENCHMARK_VOXEL_COUNT);

  // Automatic save of the scene after the edits above.
  await page.evaluate(() => {
    window.__perfProbe.timeouts = [];
    window.__perfProbe.databaseWrites = [];
  });
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(AUTOSAVE_WAIT_MS);
  const autosave = await page.evaluate(() => {
    const probe = window.__perfProbe;
    const write = probe.databaseWrites.at(-1);
    if (write?.end === null || write === undefined) return null;
    const timer = probe.timeouts.find(
      (sample) =>
        sample.start <= write.start && write.start <= sample.start + sample.duration,
    );
    if (timer === undefined) return null;
    return { blocking: timer.duration, total: write.end - timer.start };
  });
  if (autosave === null) throw new Error('No automatic save was observed.');
  measures.push(
    {
      label: 'Sauvegarde automatique : page occupée (sérialisation)',
      value: round(autosave.blocking),
      unit: 'ms',
    },
    {
      label: "Sauvegarde automatique : jusqu'à l'écriture terminée",
      value: round(autosave.total),
      unit: 'ms',
    },
  );

  // One step of the timeline, backward then forward.
  const stepLatencies: number[] = [];
  for (const name of [
    "Reculer d'une étape",
    "Reculer d'une étape",
    "Reculer d'une étape",
    "Avancer d'une étape",
    "Avancer d'une étape",
    "Avancer d'une étape",
  ]) {
    const button = page.getByRole('button', { name });
    const latency = await measure(page, 'click', () => button.click());
    stepLatencies.push(latency.toFrame);
  }
  measures.push(
    {
      label: 'Pas de frise → image affichée (médiane)',
      value: round(median(stepLatencies)),
      unit: 'ms',
    },
    {
      label: 'Pas de frise → image affichée (maximum)',
      value: round(Math.max(...stepLatencies)),
      unit: 'ms',
    },
  );

  // A 64 × 16 × 64 box over the plaza, from its far corner to the top of the lamp post.
  const { min, max } = BENCHMARK_CLEARING;
  const boxStart = aim.columnTop(min.x, min.z);
  const boxEnd = aim.columnTop(max.x, max.z);
  if (boxStart === null || boxEnd === null) {
    throw new Error('A corner of the clearing is hidden from the start camera.');
  }
  const boxVoxels = 64 * 16 * 64 - (max.y - min.y);
  const beforeBox = await readMemory(page);
  await page.keyboard.press('b');
  await page.mouse.move(boxStart.x, boxStart.y);
  await page.mouse.down();
  await page.mouse.move(boxEnd.x, boxEnd.y, { steps: 8 });
  await expect(page.getByTestId('box-size')).toHaveText('64 × 16 × 64');
  const boxed = await measure(page, 'pointerup', () => page.mouse.up());
  await expectVoxelCount(page, BENCHMARK_VOXEL_COUNT + boxVoxels);
  const afterBox = await readMemory(page);
  measures.push(
    {
      label: `Boîte 64 × 16 × 64 (${String(boxVoxels)} voxels) → image affichée`,
      value: round(boxed.toFrame),
      unit: 'ms',
    },
    {
      label: 'Boîte 64 × 16 × 64 : page occupée au relâchement',
      value: round(boxed.handling),
      unit: 'ms',
    },
    {
      label: 'Boîte 64 × 16 × 64 : mémoire JS ajoutée (tas + tableaux typés)',
      value: round(afterBox.heap + afterBox.buffers - beforeBox.heap - beforeBox.buffers),
      unit: 'Mo',
    },
  );
  const unboxed = await measure(page, 'keydown', () => page.keyboard.press('Control+z'));
  await expectVoxelCount(page, BENCHMARK_VOXEL_COUNT);
  // The scene is as before the box, which is now held by the history only.
  const afterUndo = await readMemory(page);
  measures.push(
    {
      label: 'Annulation de la boîte → image affichée',
      value: round(unboxed.toFrame),
      unit: 'ms',
    },
    {
      label: "Boîte annulée : mémoire JS gardée par l'historique",
      value: round(
        afterUndo.heap + afterUndo.buffers - beforeBox.heap - beforeBox.buffers,
      ),
      unit: 'Mo',
    },
  );

  // A fill of the bedrock band, one region under the whole grid, clicked on its side.
  const bedrock = [...benchmark.grid.filledVoxels()].filter(
    ({ color }) => color === BENCHMARK_BEDROCK_COLOR,
  ).length;
  const side = aim.project(benchmark.grid.size.x, 1.5, 100.5);
  const sideHit = aim.pick(side);
  if (
    sideHit?.kind !== 'voxel' ||
    benchmark.grid.getColor(sideHit.voxel.x, sideHit.voxel.y, sideHit.voxel.z) !==
      BENCHMARK_BEDROCK_COLOR
  ) {
    throw new Error('The side of the bedrock band is hidden from the start camera.');
  }
  await page.keyboard.press('r');
  await page.mouse.move(side.x, side.y);
  const filled = await measure(page, 'pointerdown', () => page.mouse.down());
  await page.mouse.up();
  measures.push(
    {
      label: `Remplissage de ${String(bedrock)} voxels → image affichée`,
      value: round(filled.toFrame),
      unit: 'ms',
    },
    {
      label: 'Remplissage : page occupée au clic',
      value: round(filled.handling),
      unit: 'ms',
    },
  );
  const unfilled = await measure(page, 'keydown', () => page.keyboard.press('Control+z'));
  measures.push({
    label: 'Annulation du remplissage → image affichée',
    value: round(unfilled.toFrame),
    unit: 'ms',
  });

  const edited = await readMemory(page);
  measures.push({
    label: 'Mémoire JS après les éditions (tas + tableaux typés)',
    value: round(edited.heap + edited.buffers),
    unit: 'Mo',
  });

  // Export to .glb: total time, and the longest moment the page could not draw.
  await settle(page);
  await page.evaluate(() => {
    const probe = window.__perfProbe;
    probe.downloads = [];
    probe.ticks = [];
    probe.ticking = true;
  });
  await page.getByRole('button', { name: 'Exporter' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  const download = await downloading;
  const exported = await page.evaluate(() => {
    const probe = window.__perfProbe;
    probe.ticking = false;
    const started = probe.inputs.click ?? 0;
    const ended = probe.downloads.at(-1) ?? 0;
    const ticks = [started, ...probe.ticks.filter((tick) => tick > started), ended];
    let longestBlock = 0;
    for (let index = 1; index < ticks.length; index += 1) {
      const gap = (ticks[index] ?? 0) - (ticks[index - 1] ?? 0);
      longestBlock = Math.max(longestBlock, gap);
    }
    return { duration: ended - started, longestBlock };
  });
  const { size: fileSize } = await stat(await download.path());
  expect(download.suggestedFilename()).toMatch(/\.glb$/);
  measures.push(
    {
      label: 'Export .glb : durée totale',
      value: round(exported.duration),
      unit: 'ms',
      threshold: `< ${String(MAX_EXPORT_MS)}`,
    },
    {
      label: 'Export .glb : plus long blocage de la page',
      value: round(exported.longestBlock),
      unit: 'ms',
    },
    {
      label: 'Export .glb : taille du fichier',
      value: round(fileSize / 1e6),
      unit: 'Mo',
    },
  );
  expect.soft(exported.duration, 'export').toBeLessThan(MAX_EXPORT_MS);

  await report(testInfo.project.name, 'editing', renderer, measures);
});

test('orbit of the 200 000-voxel scene in the maquette preview', async ({
  page,
}, testInfo) => {
  await openInstrumentedEditor(page);
  await openBenchmarkScene(page);
  const renderer = await readRenderer(page);
  const capped = testInfo.project.name !== UNCAPPED_PROJECT;
  await showPreview(page);
  const measures: Measure[] = [];

  for (const size of ORBIT_WINDOW_SIZES) {
    await page.setViewportSize(size);
    const sizeLabel = `${String(size.width)} × ${String(size.height)}`;
    const frames = await orbit(page, false);
    const { fps, onePercentLow, cpu, whole } = summarizeOrbit(
      frames,
      await orbit(page, true),
    );
    measures.push(
      {
        label: `Aperçu, orbite ${sizeLabel} : images/s${capped ? '' : ' (sans plafond)'}`,
        value: round(fps),
        unit: 'img/s',
        threshold: `≥ ${String(MIN_PREVIEW_ORBIT_FPS)}`,
      },
      {
        label: `Aperçu, orbite ${sizeLabel} : images/s, 1 % les plus lentes`,
        value: round(onePercentLow),
        unit: 'img/s',
      },
      {
        label: `Aperçu, orbite ${sizeLabel} : temps processeur d'une image (médiane)`,
        value: round(cpu),
        unit: 'ms',
      },
      {
        label: `Aperçu, orbite ${sizeLabel} : image complète, GPU attendu (médiane)`,
        value: round(whole),
        unit: 'ms',
      },
    );
    if (size === ORBIT_WINDOW_SIZES[0]) {
      const last = frames.at(-1);
      measures.push(
        { label: 'Aperçu : triangles par image', value: last?.triangles ?? 0, unit: '' },
        {
          label: 'Aperçu : appels de dessin par image',
          value: last?.draws ?? 0,
          unit: '',
        },
      );
    }
    expect
      .soft(fps, `preview orbit at ${sizeLabel}`)
      .toBeGreaterThanOrEqual(MIN_PREVIEW_ORBIT_FPS);
  }

  await report(testInfo.project.name, 'preview-orbit', renderer, measures);
});

test('switch, editing and capture of the 200 000-voxel scene in the maquette preview', async ({
  playwright,
}, testInfo) => {
  test.skip(
    testInfo.project.name === UNCAPPED_PROJECT,
    'Measured once, with the frame rate cap of a real screen.',
  );
  const { browser, page } = await launchFreshBrowser(playwright.chromium, testInfo);
  const canvas = await openInstrumentedEditor(page);
  await openBenchmarkScene(page);
  const renderer = await readRenderer(page);
  const measures: Measure[] = [];
  await saveScreenshot(page, 'mode-edition');

  // First switch of a browser session: the passes are created, their shaders compiled.
  const firstSwitch = await showPreview(page);
  measures.push(
    {
      label: 'Bascule édition → aperçu, première fois → image affichée',
      value: round(firstSwitch.toFrame),
      unit: 'ms',
      threshold: `< ${String(MAX_PREVIEW_SWITCH_MS)}`,
    },
    {
      label: 'Bascule édition → aperçu, première fois : page occupée',
      value: round(firstSwitch.handling),
      unit: 'ms',
    },
  );
  expect.soft(firstSwitch.toFrame, 'first switch').toBeLessThan(MAX_PREVIEW_SWITCH_MS);
  await saveScreenshot(page, 'apercu-maquette');

  // Later switches reuse the passes.
  const toggle = page.getByRole('switch', { name: 'Aperçu maquette' });
  const back = await measure(page, 'click', () => toggle.click());
  const again = await showPreview(page);
  measures.push(
    {
      label: 'Bascule aperçu → édition → image affichée',
      value: round(back.toFrame),
      unit: 'ms',
    },
    {
      label: 'Bascule édition → aperçu, fois suivantes → image affichée',
      value: round(again.toFrame),
      unit: 'ms',
      threshold: `< ${String(MAX_PREVIEW_SWITCH_MS)}`,
    },
  );

  // Single voxels laid in the preview: remeshing, shadow map and the passes.
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('The viewport canvas is not displayed.');
  const places = findEditPlaces(new Aim(box));
  await page.keyboard.press('a');
  const latencies: Latency[] = [];
  for (const place of places) {
    await page.mouse.move(place.x, place.y);
    latencies.push(await measure(page, 'pointerdown', () => page.mouse.down()));
    await page.mouse.up();
  }
  const toFrame = latencies.map((latency) => latency.toFrame);
  measures.push(
    {
      label: "Aperçu, pose d'un voxel → image affichée (médiane)",
      value: round(median(toFrame)),
      unit: 'ms',
      threshold: `< ${String(MAX_PREVIEW_EDIT_LATENCY_MS)}`,
    },
    {
      label: "Aperçu, pose d'un voxel → image affichée (maximum)",
      value: round(Math.max(...toFrame)),
      unit: 'ms',
      threshold: `< ${String(MAX_PREVIEW_EDIT_LATENCY_MS)}`,
    },
  );
  expect
    .soft(Math.max(...toFrame), 'voxel laid in the preview')
    .toBeLessThan(MAX_PREVIEW_EDIT_LATENCY_MS);
  await expectVoxelCount(page, BENCHMARK_VOXEL_COUNT + EDIT_SAMPLE_COUNT);

  // Capture at the size of the viewport: from the click to the download of the file.
  await settle(page);
  await page.evaluate(() => {
    window.__perfProbe.downloads = [];
  });
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Capture PNG' }).click();
  const download = await downloading;
  const captureDuration = await page.evaluate(() => {
    const probe = window.__perfProbe;
    return (probe.downloads.at(-1) ?? 0) - (probe.inputs.click ?? 0);
  });
  const { size: fileSize } = await stat(await download.path());
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  measures.push(
    {
      label: "Capture PNG ×1 depuis l'aperçu : du clic au téléchargement",
      value: round(captureDuration),
      unit: 'ms',
      threshold: `< ${String(MAX_CAPTURE_MS)}`,
    },
    {
      label: 'Capture PNG ×1 : taille du fichier',
      value: round(fileSize / 1e6),
      unit: 'Mo',
    },
  );
  expect.soft(captureDuration, 'capture').toBeLessThan(MAX_CAPTURE_MS);

  await report(testInfo.project.name, 'preview', renderer, measures);
  await browser.close();
});

test('first capture of the 200 000-voxel scene, from the editing view', async ({
  playwright,
}, testInfo) => {
  test.skip(
    testInfo.project.name === UNCAPPED_PROJECT,
    'Measured once, with the frame rate cap of a real screen.',
  );
  const { browser, page } = await launchFreshBrowser(playwright.chromium, testInfo);
  await openInstrumentedEditor(page);
  await openBenchmarkScene(page);
  const renderer = await readRenderer(page);

  // The capture has to start the preview first: passes created, shaders compiled.
  await settle(page);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Capture PNG' }).click();
  await downloading;
  const duration = await page.evaluate(() => {
    const probe = window.__perfProbe;
    return (probe.downloads.at(-1) ?? 0) - (probe.inputs.click ?? 0);
  });
  await expect(page.getByRole('switch', { name: 'Aperçu maquette' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  expect.soft(duration, 'first capture').toBeLessThan(MAX_CAPTURE_MS);

  await report(testInfo.project.name, 'first-capture', renderer, [
    {
      label:
        "Première capture PNG ×1 depuis le mode édition (démarrage de l'aperçu inclus)",
      value: round(duration),
      unit: 'ms',
      threshold: `< ${String(MAX_CAPTURE_MS)}`,
    },
  ]);
  await browser.close();
});

test('pure computations on the 200 000-voxel scene, outside the browser', async () => {
  const testInfo = test.info();
  test.skip(
    testInfo.project.name === UNCAPPED_PROJECT,
    'Does not depend on the browser flags.',
  );
  // Timed in the test runner (Node, same JavaScript engine family as Chromium): an
  // indication of where the time goes, not a figure of F7.
  const scene: Scene = createBenchmarkScene();
  const { grid, palette } = scene;
  const measures: Measure[] = [];
  const add = (label: string, value: number, unit = 'ms'): void => {
    measures.push({ label, value: round(value), unit });
  };

  const coords: ChunkCoord[] = [];
  for (let cz = 0; cz < grid.chunkCounts.z; cz += 1) {
    for (let cy = 0; cy < grid.chunkCounts.y; cy += 1) {
      for (let cx = 0; cx < grid.chunkCounts.x; cx += 1) coords.push({ cx, cy, cz });
    }
  }
  const faceCounts = coords.map((coord) => meshChunk(grid, palette, coord).faceCount);
  const mostFaces = Math.max(...faceCounts);
  const busiest = coords[faceCounts.indexOf(mostFaces)] ?? { cx: 0, cy: 0, cz: 0 };
  add(
    `Maillage des ${String(coords.length)} chunks`,
    time(() => {
      for (const coord of coords) meshChunk(grid, palette, coord);
    }),
  );
  add(
    'Faces du maillage par chunk',
    faceCounts.reduce((sum, count) => sum + count, 0),
    '',
  );
  add(
    `Maillage du chunk le plus chargé (${String(mostFaces)} faces)`,
    time(() => meshChunk(grid, palette, busiest)),
  );
  add(
    'Greedy meshing de toutes les étapes',
    time(() => meshSteps(grid, palette)),
  );
  add(
    'Rectangles du greedy meshing',
    meshSteps(grid, palette).reduce((sum, step) => sum + step.quadCount, 0),
    '',
  );
  add(
    'Comptage des voxels par étape',
    time(() => countVoxelsByStep(grid, scene.stepCount)),
  );
  add(
    'Sérialisation du fichier projet',
    time(() => serializeProject(scene)),
  );

  const history = new CommandHistory(grid);
  const { min, max } = BENCHMARK_CLEARING;
  const boxCommand = (): Command =>
    createCommand(grid, resolveBoxEdits(scene, 1, min, max));
  add('Boîte 64 × 16 × 64 : calcul des voxels et de la commande', time(boxCommand));
  const box = boxCommand();
  add(
    'Boîte 64 × 16 × 64 : application puis annulation',
    time(() => {
      history.execute(box);
      history.undo();
    }),
  );
  const fillCommand = (): Command =>
    createCommand(
      grid,
      resolveFillEdits(scene, 1, {
        kind: 'voxel',
        voxel: { x: 0, y: 0, z: 0 },
        normal: { x: -1, y: 0, z: 0 },
        adjacent: { x: -1, y: 0, z: 0 },
      }),
    );
  add('Remplissage du socle : calcul des voxels et de la commande', time(fillCommand));
  const fill = fillCommand();
  add(
    'Remplissage du socle : application puis annulation',
    time(() => {
      history.execute(fill);
      history.undo();
    }),
  );
  expect(grid.voxelCount).toBe(BENCHMARK_VOXEL_COUNT);

  await report(testInfo.project.name, 'computations', 'none (Node)', measures);
});
