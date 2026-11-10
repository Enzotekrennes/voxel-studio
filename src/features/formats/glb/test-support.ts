/**
 * Helpers shared by the tests of the `.glb` export and by the script that writes the
 * reference file of the Blender tests: the three-step reference scene and a minimal
 * reader of binary glTF files. Not part of the public API.
 */
import { createScene, setSceneSteps, type RgbaColor, type Scene } from '../../scene';

/** Colors of the three steps of the reference scene, by step; palette indexes 1 to 3. */
export const THREE_STEPS_COLORS: readonly RgbaColor[] = [
  { r: 204, g: 51, b: 51, a: 255 },
  { r: 51, g: 170, b: 68, a: 255 },
  { r: 51, g: 85, b: 204, a: 255 },
];

/**
 * Creates the reference scene of the export: an 8x8x8 grid with three steps of distinct
 * colors, off-center on x and z so that an axis mix-up shows.
 * - Step 1, red: slab of 6x1x6 voxels, x and z from 1 to 6, y = 0.
 * - Step 2, green: block of 2x2x2 voxels, x and z from 2 to 3, y from 1 to 2.
 * - Step 3, blue: single voxel at (2, 3, 2).
 *
 * @returns The scene, positioned on its third step.
 */
export function createThreeStepsScene(): Scene {
  const scene = createScene({ x: 8, y: 8, z: 8 });
  THREE_STEPS_COLORS.forEach((color, position) => {
    scene.palette.setColor(position + 1, color);
  });
  for (let z = 1; z <= 6; z += 1) {
    for (let x = 1; x <= 6; x += 1) {
      scene.grid.setVoxel(x, 0, z, 1, 1);
    }
  }
  for (let z = 2; z <= 3; z += 1) {
    for (let y = 1; y <= 2; y += 1) {
      for (let x = 2; x <= 3; x += 1) {
        scene.grid.setVoxel(x, y, z, 2, 2);
      }
    }
  }
  scene.grid.setVoxel(2, 3, 2, 3, 3);
  setSceneSteps(scene, 3, 3);
  return scene;
}

/** Part of the glTF JSON the tests read. */
export interface GltfJson {
  readonly asset: { readonly version: string };
  readonly scene?: number;
  readonly scenes: readonly {
    readonly nodes?: readonly number[];
    readonly extras?: Readonly<Record<string, unknown>>;
  }[];
  readonly nodes?: readonly {
    readonly name?: string;
    readonly mesh?: number;
    readonly translation?: readonly number[];
    readonly rotation?: readonly number[];
    readonly scale?: readonly number[];
    readonly matrix?: readonly number[];
    readonly extras?: Readonly<Record<string, unknown>>;
  }[];
  readonly meshes?: readonly {
    readonly primitives: readonly {
      readonly attributes: Readonly<Record<string, number>>;
      readonly indices?: number;
      readonly material?: number;
    }[];
  }[];
  readonly materials?: readonly { readonly name?: string }[];
  readonly accessors?: readonly {
    readonly bufferView: number;
    readonly byteOffset?: number;
    readonly componentType: number;
    readonly count: number;
    readonly type: string;
  }[];
  readonly bufferViews?: readonly {
    readonly byteOffset?: number;
    readonly byteLength: number;
  }[];
}

/** A binary glTF file split into its two chunks. */
export interface ParsedGlb {
  /** Content of the JSON chunk. */
  readonly json: GltfJson;
  /** Content of the binary chunk. */
  readonly binary: DataView;
}

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const JSON_CHUNK_TYPE = 0x4e4f534a;
const BINARY_CHUNK_TYPE = 0x004e4942;
const HEADER_LENGTH = 12;
const CHUNK_HEADER_LENGTH = 8;

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;
const COMPONENTS_PER_TYPE: Readonly<Record<string, number>> = { SCALAR: 1, VEC3: 3 };

/**
 * Splits a binary glTF file into its JSON and its binary chunk, checking the header.
 *
 * @param data - Content of a `.glb` file.
 * @returns The parsed JSON and a view on the binary chunk.
 * @throws Error when the magic number, the version, the declared length or the chunk
 *   layout is not that of a binary glTF 2.0 file.
 */
export function parseGlb(data: ArrayBuffer): ParsedGlb {
  const view = new DataView(data);
  if (view.getUint32(0, true) !== GLB_MAGIC)
    throw new Error('Not a GLB file: bad magic.');
  if (view.getUint32(4, true) !== GLB_VERSION) throw new Error('Not a GLB 2 file.');
  if (view.getUint32(8, true) !== data.byteLength) {
    throw new Error('GLB header length differs from the file length.');
  }

  const jsonLength = view.getUint32(HEADER_LENGTH, true);
  if (view.getUint32(HEADER_LENGTH + 4, true) !== JSON_CHUNK_TYPE) {
    throw new Error('First GLB chunk is not JSON.');
  }
  const jsonStart = HEADER_LENGTH + CHUNK_HEADER_LENGTH;
  const text = new TextDecoder().decode(new Uint8Array(data, jsonStart, jsonLength));
  // The file comes from the exporter under test; the tests assert on the fields they read.
  const json = JSON.parse(text) as GltfJson;

  const binaryHeader = jsonStart + jsonLength;
  const binaryLength = view.getUint32(binaryHeader, true);
  if (view.getUint32(binaryHeader + 4, true) !== BINARY_CHUNK_TYPE) {
    throw new Error('Second GLB chunk is not binary.');
  }
  return {
    json,
    binary: new DataView(data, binaryHeader + CHUNK_HEADER_LENGTH, binaryLength),
  };
}

/**
 * Reads the values of an accessor of a parsed file.
 *
 * @param glb - File parsed by `parseGlb`.
 * @param accessorIndex - Index of the accessor in the JSON.
 * @returns Every component of every element, in order (3 numbers per `VEC3` element).
 * @throws Error when the accessor is missing or uses a type the export never writes.
 */
export function readAccessor(glb: ParsedGlb, accessorIndex: number): number[] {
  const accessor = glb.json.accessors?.[accessorIndex];
  const bufferView = glb.json.bufferViews?.[accessor?.bufferView ?? -1];
  const components = COMPONENTS_PER_TYPE[accessor?.type ?? ''];
  if (accessor === undefined || bufferView === undefined || components === undefined) {
    throw new Error(`Accessor ${String(accessorIndex)} is missing or unsupported.`);
  }
  const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const values: number[] = [];
  for (let index = 0; index < accessor.count * components; index += 1) {
    switch (accessor.componentType) {
      case FLOAT:
        values.push(glb.binary.getFloat32(start + index * 4, true));
        break;
      case UNSIGNED_INT:
        values.push(glb.binary.getUint32(start + index * 4, true));
        break;
      case UNSIGNED_SHORT:
        values.push(glb.binary.getUint16(start + index * 2, true));
        break;
      default:
        throw new Error(
          `Unsupported component type ${String(accessor.componentType)} in accessor ${String(accessorIndex)}.`,
        );
    }
  }
  return values;
}
