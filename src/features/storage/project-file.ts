/**
 * The `.voxstudio` project file: a JSON document holding a whole scene (name, size,
 * palette, step counters and voxels). Exposes the Zod schema of the document, the pure
 * functions `serializeProject` and `parseProject`, the limits of the format and the
 * error codes of a refused file. Nothing here touches the browser (no download, no file
 * picker, no storage) nor the scene being edited: reading builds a new scene.
 *
 * Voxels are stored as one base64 string of fixed 6-byte records:
 * `x, y, z, color index, step (16 bits, little endian)`, in no particular order.
 *
 * `currentStep` is validated but not kept when reading: the editor only edits the last
 * step, so a scene read from a file always starts with its current step on the last one
 * (`currentStep = stepCount`). The application itself always writes them equal; the
 * field stays in the format for a later version that would edit earlier steps.
 */
import { z } from 'zod';

import {
  EMPTY_COLOR,
  FIRST_STEP,
  MAX_SCENE_SIZE,
  MAX_STEP,
  MIN_SCENE_SIZE,
  PALETTE_COLOR_COUNT,
  createScene,
  setSceneSteps,
  type RgbaColor,
  type Scene,
} from '../scene';

/** Version written in the files; a file with another version is refused. */
export const PROJECT_FILE_VERSION = 1;

/** Extension of a project file, dot included. */
export const PROJECT_FILE_EXTENSION = '.voxstudio';

/** Bytes of one voxel record: x, y, z, color (1 byte each) and step (2 bytes). */
const VOXEL_RECORD_BYTES = 6;

/** Offset of the step inside a voxel record. */
const STEP_OFFSET = 4;

/** Channels stored per palette color: red, green, blue, alpha. */
const CHANNELS_PER_COLOR = 4;

/**
 * Room left for everything but the voxels in the size limit: the 1020 palette numbers
 * (about 4 KB), the name and the other fields fit many times in 64 KB.
 */
const ENVELOPE_ALLOWANCE_BYTES = 64 * 1024;

/**
 * Largest project file accepted, in bytes: the size of a completely filled 256³ scene
 * (256³ records of 6 bytes, base64 adds one third: 128 MiB) plus the envelope. A bigger
 * file cannot be a valid project, so it is refused before its content is read.
 */
export const MAX_PROJECT_FILE_BYTES =
  Math.ceil((MAX_SCENE_SIZE ** 3 * VOXEL_RECORD_BYTES) / 3) * 4 +
  ENVELOPE_ALLOWANCE_BYTES;

/**
 * Bytes encoded per `btoa` call when writing. A multiple of 3, so that each piece encodes
 * without padding and the pieces concatenate into one valid base64 string; small enough
 * to be passed as arguments to `String.fromCharCode`.
 */
const BASE64_CHUNK_BYTES = 3 * 8192;

const axisSchema = z.int().min(MIN_SCENE_SIZE).max(MAX_SCENE_SIZE);
const channelSchema = z.int().min(0).max(255);
const stepSchema = z.int().min(FIRST_STEP).max(MAX_STEP);

/**
 * Shape of the JSON document of a project file; source of truth of {@link ProjectFile}.
 * It checks each field alone; `parseProject` adds the checks across fields (step
 * counters, voxel records against the size and the step count).
 */
export const projectFileSchema = z.object({
  /** Format version. */
  version: z.literal(PROJECT_FILE_VERSION),
  /** Scene name; absent in files written by hand, then the default name is used. */
  name: z.string().optional(),
  /** Scene size in voxels, 1 to 256 per axis. */
  size: z.object({ x: axisSchema, y: axisSchema, z: axisSchema }),
  /** The 255 colors as 1020 numbers: r, g, b, a of color 1, then of color 2, and so on. */
  palette: z.array(channelSchema).length(PALETTE_COLOR_COUNT * CHANNELS_PER_COLOR),
  /**
   * Step given to the voxels placed next, 1 to `stepCount`. Checked, then replaced by
   * `stepCount` when reading (see the file header).
   */
  currentStep: stepSchema,
  /** Number of build steps, 1 to 65535. */
  stepCount: stepSchema,
  /** Voxel records, base64 encoded. */
  voxels: z.string(),
});

/** JSON document of a project file. */
export type ProjectFile = z.infer<typeof projectFileSchema>;

/** Why a project file was refused. */
export type ProjectFileErrorCode =
  /** Bigger than {@link MAX_PROJECT_FILE_BYTES}. */
  | 'FILE_TOO_LARGE'
  /** The content is not JSON. */
  | 'INVALID_JSON'
  /** The `version` field is not the one this application reads. */
  | 'UNSUPPORTED_VERSION'
  /** JSON, but not a project: a field is missing or has the wrong type. */
  | 'INVALID_STRUCTURE'
  /** A scene axis is not an integer from 1 to 256. */
  | 'INVALID_SIZE'
  /** The palette has not 1020 values, or a value is not an integer from 0 to 255. */
  | 'INVALID_PALETTE'
  /** The step counters are not integers with 1 ≤ current step ≤ step count ≤ 65535. */
  | 'INVALID_STEPS'
  /** The voxel data is not valid base64. */
  | 'INVALID_BASE64'
  /** The decoded voxel data is not a whole number of 6-byte records. */
  | 'INVALID_VOXEL_DATA_LENGTH'
  /** A voxel lies outside the scene size. */
  | 'VOXEL_OUT_OF_BOUNDS'
  /** A voxel has color index 0, which means "empty". */
  | 'INVALID_VOXEL_COLOR'
  /** A voxel has step 0 or a step after the step count. */
  | 'INVALID_VOXEL_STEP'
  /** Two voxel records have the same position. */
  | 'DUPLICATE_VOXEL';

/** A refused project file. */
export interface ProjectFileError {
  /** Machine-readable reason; the interface maps it to the message shown. */
  readonly code: ProjectFileErrorCode;
  /** Technical explanation in English, for logs and tests; not shown to the user. */
  readonly detail: string;
}

/** Outcome of reading a project file. */
export type ProjectReadResult =
  | {
      readonly ok: true;
      /** New scene built from the file, independent of the scene being edited. */
      readonly scene: Scene;
    }
  | { readonly ok: false; readonly error: ProjectFileError };

/** Builds a refusal. */
function refuse(code: ProjectFileErrorCode, detail: string): ProjectReadResult {
  return { ok: false, error: { code, detail } };
}

/**
 * Encodes bytes in base64.
 *
 * @param bytes - Data to encode; may be empty.
 * @returns The standard base64 text, padded with `=`.
 */
function encodeBase64(bytes: Uint8Array): string {
  const pieces: string[] = [];
  for (let start = 0; start < bytes.length; start += BASE64_CHUNK_BYTES) {
    const chunk = bytes.subarray(start, start + BASE64_CHUNK_BYTES);
    pieces.push(btoa(String.fromCharCode(...chunk)));
  }
  return pieces.join('');
}

/**
 * Decodes base64 text, strictly: `atob` alone would skip white space.
 *
 * @param text - Text to decode.
 * @returns The bytes, or `null` when the text is not padded base64 made only of the 64
 *   characters of the alphabet.
 */
function decodeBase64(text: string): Uint8Array | null {
  if (text.length % 4 !== 0) return null;
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    // atob throws on any character outside the alphabet: the text is not base64.
    return null;
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  // Characters skipped by atob (white space) show up as missing bytes.
  if (binary.length !== (text.length / 4) * 3 - padding) return null;
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Writes the filled voxels of a scene as 6-byte records.
 *
 * @param scene - Scene to read.
 * @returns `voxelCount × 6` bytes.
 */
function packVoxels(scene: Scene): Uint8Array {
  const bytes = new Uint8Array(scene.grid.voxelCount * VOXEL_RECORD_BYTES);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const voxel of scene.grid.filledVoxels()) {
    view.setUint8(offset, voxel.x);
    view.setUint8(offset + 1, voxel.y);
    view.setUint8(offset + 2, voxel.z);
    view.setUint8(offset + 3, voxel.color);
    view.setUint16(offset + STEP_OFFSET, voxel.step, true);
    offset += VOXEL_RECORD_BYTES;
  }
  return bytes;
}

/**
 * Writes a scene as the text of a `.voxstudio` file.
 *
 * @param scene - Scene to write; it is only read.
 * @returns The JSON text. Reading it back with {@link parseProject} gives a scene with
 *   the same name, size, palette, step counters and voxels (position, color, step).
 */
export function serializeProject(scene: Scene): string {
  const palette: number[] = [];
  for (let index = 1; index <= PALETTE_COLOR_COUNT; index += 1) {
    const color = scene.palette.getColor(index);
    palette.push(color.r, color.g, color.b, color.a);
  }
  const file: ProjectFile = {
    version: PROJECT_FILE_VERSION,
    name: scene.name,
    size: scene.grid.size,
    palette,
    currentStep: scene.currentStep,
    stepCount: scene.stepCount,
    voxels: encodeBase64(packVoxels(scene)),
  };
  return JSON.stringify(file);
}

/** Error code of a schema failure, from the field of the document that failed. */
const SCHEMA_ERROR_CODES: Readonly<Record<string, ProjectFileErrorCode>> = {
  size: 'INVALID_SIZE',
  palette: 'INVALID_PALETTE',
  currentStep: 'INVALID_STEPS',
  stepCount: 'INVALID_STEPS',
};

/**
 * Checks parsed JSON against the schema and the rule tying the two step counters.
 *
 * @param document - Value returned by `JSON.parse`.
 * @returns The typed document, or the refusal.
 */
function validateDocument(
  document: unknown,
):
  | { readonly ok: true; readonly file: ProjectFile }
  | { readonly ok: false; readonly error: ProjectFileError } {
  const fail = (code: ProjectFileErrorCode, detail: string) =>
    ({ ok: false, error: { code, detail } }) as const;

  if (typeof document !== 'object' || document === null || Array.isArray(document)) {
    return fail('INVALID_STRUCTURE', 'The document is not a JSON object.');
  }
  // The version is checked first: the other fields of a future version may differ.
  const version: unknown = Reflect.get(document, 'version');
  if (version !== undefined && version !== PROJECT_FILE_VERSION) {
    return fail(
      'UNSUPPORTED_VERSION',
      `Unsupported version ${JSON.stringify(version)}: expected ${String(PROJECT_FILE_VERSION)}.`,
    );
  }
  const parsed = projectFileSchema.safeParse(document);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? '');
    return fail(
      SCHEMA_ERROR_CODES[field] ?? 'INVALID_STRUCTURE',
      `Invalid field "${issue?.path.join('.') ?? ''}": ${issue?.message ?? 'unknown issue'}.`,
    );
  }
  const file = parsed.data;
  if (file.currentStep > file.stepCount) {
    return fail(
      'INVALID_STEPS',
      `Current step ${String(file.currentStep)} is after the step count ${String(file.stepCount)}.`,
    );
  }
  return { ok: true, file };
}

/**
 * Fills the grid of a new scene from voxel records, checking each one.
 *
 * @param scene - Empty scene with its final size and step counters.
 * @param records - Decoded voxel data, a whole number of 6-byte records.
 * @returns The refusal of the first invalid record, or `null` when all were written.
 */
function unpackVoxels(scene: Scene, records: Uint8Array): ProjectFileError | null {
  const { grid, stepCount } = scene;
  const view = new DataView(records.buffer, records.byteOffset, records.byteLength);
  for (let offset = 0; offset < records.length; offset += VOXEL_RECORD_BYTES) {
    const x = view.getUint8(offset);
    const y = view.getUint8(offset + 1);
    const z = view.getUint8(offset + 2);
    const color = view.getUint8(offset + 3);
    const step = view.getUint16(offset + STEP_OFFSET, true);
    const where = `Voxel record ${String(offset / VOXEL_RECORD_BYTES)} at (${String(x)}, ${String(y)}, ${String(z)})`;
    if (!grid.contains(x, y, z)) {
      return {
        code: 'VOXEL_OUT_OF_BOUNDS',
        detail: `${where} is outside the ${String(grid.size.x)}x${String(grid.size.y)}x${String(grid.size.z)} grid.`,
      };
    }
    // The color is one byte, so it cannot exceed 255; only "empty" is invalid.
    if (color === EMPTY_COLOR) {
      return { code: 'INVALID_VOXEL_COLOR', detail: `${where} has color index 0.` };
    }
    if (step < FIRST_STEP || step > stepCount) {
      return {
        code: 'INVALID_VOXEL_STEP',
        detail: `${where} has step ${String(step)}: expected ${String(FIRST_STEP)} to ${String(stepCount)}.`,
      };
    }
    if (grid.getColor(x, y, z) !== EMPTY_COLOR) {
      return { code: 'DUPLICATE_VOXEL', detail: `${where} is given twice.` };
    }
    grid.setVoxel(x, y, z, color, step);
  }
  return null;
}

/**
 * Reads the text of a `.voxstudio` file into a new scene, after validating all of it.
 * The scene being edited is never involved: the caller opens the returned scene only on
 * success.
 *
 * @param text - Content of the file. Check the size of the file against
 *   {@link MAX_PROJECT_FILE_BYTES} before reading it into memory; the length of the text
 *   is checked again here.
 * @returns The scene, positioned on its last step whatever `currentStep` the file
 *   holds, or the first reason why the file is refused (see
 *   {@link ProjectFileErrorCode}). Never throws on invalid content.
 */
export function parseProject(text: string): ProjectReadResult {
  if (text.length > MAX_PROJECT_FILE_BYTES) {
    return refuse(
      'FILE_TOO_LARGE',
      `The file has ${String(text.length)} characters: at most ${String(MAX_PROJECT_FILE_BYTES)} bytes are accepted.`,
    );
  }
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    return refuse('INVALID_JSON', `The content is not JSON: ${String(error)}`);
  }
  const validated = validateDocument(document);
  if (!validated.ok) return validated;
  const { file } = validated;

  const records = decodeBase64(file.voxels);
  if (records === null) {
    return refuse('INVALID_BASE64', 'The voxel data is not valid base64.');
  }
  if (records.length % VOXEL_RECORD_BYTES !== 0) {
    return refuse(
      'INVALID_VOXEL_DATA_LENGTH',
      `The voxel data has ${String(records.length)} bytes: expected a multiple of ${String(VOXEL_RECORD_BYTES)}.`,
    );
  }

  const scene = createScene(file.size, file.name);
  // New voxels always go to the last step, the only one the editor edits: a file whose
  // current step is earlier would otherwise send them silently into that earlier step.
  setSceneSteps(scene, file.stepCount, file.stepCount);
  for (let index = 1; index <= PALETTE_COLOR_COUNT; index += 1) {
    const offset = (index - 1) * CHANNELS_PER_COLOR;
    const [r = 0, g = 0, b = 0, a = 0] = file.palette.slice(
      offset,
      offset + CHANNELS_PER_COLOR,
    );
    const color: RgbaColor = { r, g, b, a };
    scene.palette.setColor(index, color);
  }
  const voxelError = unpackVoxels(scene, records);
  if (voxelError !== null) return { ok: false, error: voxelError };
  return { ok: true, scene };
}
