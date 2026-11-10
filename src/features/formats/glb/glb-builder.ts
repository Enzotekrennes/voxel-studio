/**
 * Builds the `.glb` export of a scene: one mesh per build step, greedy-meshed, with
 * vertex colors, so that Blender can animate the build order object by object.
 * Exposes the constants of the file format, `buildStepsScene` (the Three.js scene that is
 * exported) and `generateGlb` (the binary file). It writes no file and shows no message:
 * see `export-glb-action.ts`.
 *
 * Conventions of the exported file:
 * - Unit: glTF is in meters; one voxel is `VOXEL_SIZE_METERS` (1 cm), so a 64-voxel
 *   model is a 64 cm tabletop model in Blender.
 * - Axes: those of the editor, which are those of glTF (right-handed, y up). Blender
 *   converts to z up at import: glTF (x, y, z) becomes Blender (x, -z, y).
 * - Origin: the center of the footprint of the grid, on the floor of the grid (y = 0).
 *   It depends on the size of the grid, not on where the voxels are.
 * - Nodes: one mesh per step that has voxels, named `step_0001`, `step_0002`... after the
 *   real step number (empty steps leave gaps), with `extras.step`. The translation of a
 *   node is the center of the bounding box of its step and its vertices are relative to
 *   that center, so scaling a node makes the step grow from its own center. No rotation,
 *   scale 1.
 * - Colors: one shared material; the color is in the vertex attribute `COLOR_0`, linear
 *   RGB floats as glTF expects (the palette is sRGB).
 * - Scene `extras`: `voxelSize` (meters), `stepCount` (steps of the scene, empty ones
 *   included), `formatVersion`, `generator`.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene as ThreeScene,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

import type { Scene } from '../../scene';
import { meshSteps, type StepMeshData } from '../greedy';

/**
 * Edge length of a voxel in the exported file, in meters. 1 cm gives tabletop models
 * (a full 256-voxel grid is 2.56 m) that need no rescaling in a Blender scene in meters.
 */
export const VOXEL_SIZE_METERS = 0.01;

/**
 * Version of the conventions of the exported file (node names, extras, origin, unit).
 * Increase it when a change would break a reader such as the Blender import script.
 */
export const GLB_FORMAT_VERSION = 1;

/** Value of the `generator` entry of the scene extras: tells readers who wrote the file. */
export const GLB_GENERATOR = 'Voxel Studio';

/** Name of the single material of the exported file. */
export const GLB_MATERIAL_NAME = 'voxel_vertex_colors';

/** Prefix of the name of a step node; the step number follows, padded with zeros. */
const STEP_NODE_PREFIX = 'step_';

/** Digits of the step number in a node name; larger numbers are written in full. */
const STEP_NODE_DIGITS = 4;

/** Custom data of the exported scene, written to the `extras` of the glTF scene. */
export interface GlbSceneExtras {
  /** Edge length of a voxel, in meters. */
  readonly voxelSize: number;
  /** Number of build steps of the scene, steps without voxels included. */
  readonly stepCount: number;
  /** Version of the conventions of the file; see `GLB_FORMAT_VERSION`. */
  readonly formatVersion: number;
  /** Always `GLB_GENERATOR`. */
  readonly generator: string;
}

/** Outcome of the generation of a `.glb` file. */
export type GlbGenerationResult =
  | {
      readonly ok: true;
      /** Content of the binary glTF file. */
      readonly data: ArrayBuffer;
      /** Number of steps written to the file, that is, steps that have voxels. */
      readonly exportedStepCount: number;
    }
  | {
      readonly ok: false;
      /** `EMPTY_SCENE`: the scene holds no voxel, so there is nothing to export. */
      readonly error: 'EMPTY_SCENE';
    };

/**
 * Gives the name of the node that holds a build step in the exported file.
 *
 * @param step - Build step, 1 or more.
 * @returns `step_` followed by the step on at least 4 digits: `step_0001`, `step_0042`,
 *   `step_12345`.
 */
export function stepNodeName(step: number): string {
  return `${STEP_NODE_PREFIX}${String(step).padStart(STEP_NODE_DIGITS, '0')}`;
}

/**
 * Builds the Three.js mesh of one step: positions converted to meters, moved to the
 * export origin and made relative to the center of the bounding box of the step, which
 * becomes the position of the mesh.
 *
 * @param data - Greedy mesh of the step, in grid units.
 * @param originX - Grid x of the export origin (center of the grid footprint).
 * @param originZ - Grid z of the export origin.
 * @param material - Material shared by every step.
 * @returns The mesh, named after the step, with `userData.step`.
 */
function createStepMesh(
  data: StepMeshData,
  originX: number,
  originZ: number,
  material: MeshStandardMaterial,
): Mesh {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  data.positions.forEach((value, index) => {
    const axis = index % 3;
    min[axis] = Math.min(min[axis] ?? value, value);
    max[axis] = Math.max(max[axis] ?? value, value);
  });
  const center = [0, 1, 2].map((axis) => ((min[axis] ?? 0) + (max[axis] ?? 0)) / 2);

  const positions = new Float32Array(data.positions.length);
  data.positions.forEach((value, index) => {
    positions[index] = (value - (center[index % 3] ?? 0)) * VOXEL_SIZE_METERS;
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
  geometry.setAttribute('color', new BufferAttribute(data.colors, 3));
  geometry.setIndex(new BufferAttribute(data.indices, 1));

  const mesh = new Mesh(geometry, material);
  mesh.name = stepNodeName(data.step);
  mesh.userData = { step: data.step };
  mesh.position.set(
    ((center[0] ?? 0) - originX) * VOXEL_SIZE_METERS,
    (center[1] ?? 0) * VOXEL_SIZE_METERS,
    ((center[2] ?? 0) - originZ) * VOXEL_SIZE_METERS,
  );
  return mesh;
}

/**
 * Builds the Three.js scene that is written to the `.glb` file: one mesh per build step
 * that has voxels, in step order, all sharing one vertex-color material. The conventions
 * (unit, axes, origin, names, extras) are described in the header of this file.
 *
 * @param scene - Scene to export; it is not modified.
 * @returns The scene, with its extras in `userData`. It has no child when the scene
 *   holds no voxel. It is never rendered, so it holds no GPU resource to dispose of.
 */
export function buildStepsScene(scene: Scene): ThreeScene {
  const extras: GlbSceneExtras = {
    voxelSize: VOXEL_SIZE_METERS,
    stepCount: scene.stepCount,
    formatVersion: GLB_FORMAT_VERSION,
    generator: GLB_GENERATOR,
  };
  const root = new ThreeScene();
  root.userData = { ...extras };

  // Matte and non-metallic: a neutral base for a painted model; the color comes from the
  // vertices only.
  const material = new MeshStandardMaterial({
    name: GLB_MATERIAL_NAME,
    vertexColors: true,
    roughness: 1,
    metalness: 0,
  });
  const originX = scene.grid.size.x / 2;
  const originZ = scene.grid.size.z / 2;
  for (const data of meshSteps(scene.grid, scene.palette)) {
    root.add(createStepMesh(data, originX, originZ, material));
  }
  return root;
}

/**
 * Generates the `.glb` file of a scene, with one mesh per build step. The conventions of
 * the file are described in the header of this file.
 *
 * @param scene - Scene to export; it is not modified.
 * @returns The content of the file and the number of steps written, or the error
 *   `EMPTY_SCENE` when the scene holds no voxel (nothing is generated).
 * @throws Error when the glTF exporter fails or does not return binary data.
 * @remarks Meshing runs synchronously before the first `await`: on a large scene the
 *   call blocks the page for the time of the meshing.
 */
export async function generateGlb(scene: Scene): Promise<GlbGenerationResult> {
  if (scene.grid.voxelCount === 0) return { ok: false, error: 'EMPTY_SCENE' };

  const root = buildStepsScene(scene);
  // `trs` writes the position of each node as a translation instead of a matrix.
  const output = await new GLTFExporter().parseAsync(root, { binary: true, trs: true });
  if (!(output instanceof ArrayBuffer)) {
    throw new Error(
      'The glTF exporter returned JSON instead of binary data: check that the "binary" option is still supported by the installed Three.js version.',
    );
  }
  return { ok: true, data: output, exportedStepCount: root.children.length };
}
