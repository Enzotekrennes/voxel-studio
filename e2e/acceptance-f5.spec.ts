/**
 * Acceptance tests of F5 (`.glb` export with steps), written from the outside: the file
 * downloaded by "Exporter" is decoded here with its own small glTF reader (header, JSON
 * chunk, accessors), and its content is compared with the scene that was exported, not
 * with the exporter's code. Exported files are kept in `tests/evidence/f5/` so they can
 * be opened in other tools.
 */
import { copyFile, mkdir } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import {
  editActiveColorHex,
  exportGlbFile,
  expectFooter,
  message,
  openProjectBytes,
  parseGlb,
  projectFile,
  readAccessor,
  srgbToLinear,
  triangleCount,
  type FileVoxel,
  type Glb,
  type Rgba,
} from './acceptance-support';
import { clickAndLeave, openEditor, viewportPoints } from './support';

/** Folder of the exported files and screenshots kept as proof. */
const EVIDENCE = 'tests/evidence/f5';

/** Edge of a voxel in the exported file, in meters (1 cm, see the header of the exporter). */
const VOXEL = 0.01;

/** Tolerance on float32 values compared with values computed here in double precision. */
const EPSILON = 1e-5;

/** Keeps a copy of an exported file next to the other proofs. */
async function keep(path: string, name: string): Promise<void> {
  await mkdir(EVIDENCE, { recursive: true });
  await copyFile(path, `${EVIDENCE}/${name}`);
}

/** Opens the editor and loads a hand-made scene. */
async function openScene(page: Page, content: Buffer): Promise<void> {
  await openEditor(page);
  await openProjectBytes(page, content, 'scene-test.voxstudio');
}

/** Index of the mesh used by the node named after a step. */
function nodeOf(glb: Glb, step: number) {
  const name = `step_${String(step).padStart(4, '0')}`;
  const node = glb.json.nodes.find((candidate) => candidate.name === name);
  if (node === undefined) throw new Error(`No node ${name}`);
  return node;
}

/** The three-step scene used by several tests. */
const THREE_STEPS: FileVoxel[] = [
  { x: 3, y: 0, z: 3, color: 1, step: 1 },
  { x: 7, y: 0, z: 3, color: 2, step: 2 },
  { x: 11, y: 0, z: 3, color: 3, step: 3 },
];

/** Palette of the multicolor tests. */
const COLORS: Record<number, Rgba> = {
  1: [255, 0, 0, 255],
  2: [0, 255, 0, 255],
  3: [0, 0, 255, 255],
  4: [255, 128, 0, 255],
  5: [18, 52, 86, 255],
  6: [250, 250, 250, 255],
};

/** A solid block of voxels of one color and one step. */
function block(
  from: [number, number, number],
  size: [number, number, number],
  color: number,
  step: number,
): FileVoxel[] {
  const voxels: FileVoxel[] = [];
  for (let x = 0; x < size[0]; x += 1)
    for (let y = 0; y < size[1]; y += 1)
      for (let z = 0; z < size[2]; z += 1)
        voxels.push({ x: from[0] + x, y: from[1] + y, z: from[2] + z, color, step });
  return voxels;
}

test('F5.1 a scene with 3 steps exports 3 meshes step_0001 to step_0003, each with extras.step', async ({
  page,
}) => {
  await openScene(page, projectFile({ colors: COLORS, voxels: THREE_STEPS }));
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
  const exported = await exportGlbFile(page);
  await keep(exported.path, 'three-steps.glb');
  await expect(message(page, 'status', 'exporté · 3 étapes')).toHaveCount(1);
  expect(exported.fileName).toMatch(/\.glb$/);

  const glb = parseGlb(exported.bytes);
  expect(glb.version).toBe(2);
  expect(glb.declaredLength).toBe(exported.bytes.length);
  expect(glb.json.asset.version).toBe('2.0');
  expect(glb.json.meshes).toHaveLength(3);
  expect(glb.json.nodes).toHaveLength(3);
  // The name and the extras live on the node (the object in Blender), which is what
  // the build-order animation reads; each node points to its own mesh.
  glb.json.nodes.forEach((node, index) => {
    expect(node.name).toBe(`step_000${String(index + 1)}`);
    expect(node.extras).toEqual({ step: index + 1 });
    expect(node.mesh).toBe(index);
  });
  // Every node is in the scene, and the scene says how many steps there are.
  expect(glb.json.scenes[0]?.nodes).toEqual([0, 1, 2]);
  expect(glb.json.scenes[0]?.extras).toMatchObject({ stepCount: 3, voxelSize: VOXEL });
  // One voxel each: 6 faces, 12 triangles, one shared material.
  for (let mesh = 0; mesh < 3; mesh += 1) expect(triangleCount(glb, mesh)).toBe(12);
  expect(glb.json.materials).toHaveLength(1);
});

test('F5.1b a scene built in the editor (not loaded from a file) exports the same way', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 3 / 3 · 4 voxels');

  const exported = await exportGlbFile(page);
  await keep(exported.path, 'built-in-editor.glb');
  const glb = parseGlb(exported.bytes);
  expect(glb.json.nodes.map((node) => node.name)).toEqual([
    'step_0001',
    'step_0002',
    'step_0003',
  ]);
  expect(glb.json.nodes.map((node) => node.extras?.step)).toEqual([1, 2, 3]);
  // Step 1 is a whole voxel. Later steps touch earlier voxels: the face against an
  // earlier step is never visible, so it is left out (at most 6 rectangles each).
  expect(triangleCount(glb, nodeOf(glb, 1).mesh ?? -1)).toBe(12);
  for (const step of [2, 3]) {
    const triangles = triangleCount(glb, nodeOf(glb, step).mesh ?? -1);
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThanOrEqual(12);
  }
});

test('F5.2 a solid 10×10×1 wall of one color and one step is 6 rectangles: 12 triangles', async ({
  page,
}) => {
  // A wall standing up (x, y) and a slab lying down (x, z): same solid, same count.
  const standing = block([2, 0, 5], [10, 10, 1], 1, 1);
  const lying = block([2, 0, 5], [10, 1, 10], 1, 1);
  for (const [label, voxels] of [
    ['standing', standing],
    ['lying', lying],
  ] as const) {
    await openScene(
      page,
      projectFile({ colors: COLORS, voxels, size: { x: 16, y: 16, z: 16 } }),
    );
    await expectFooter(page, '· 100 voxels');
    const exported = await exportGlbFile(page);
    await keep(exported.path, `wall-${label}.glb`);
    const glb = parseGlb(exported.bytes);

    expect(glb.json.meshes).toHaveLength(1);
    expect(triangleCount(glb, 0)).toBe(12);
    const primitive = glb.json.meshes[0]?.primitives[0];
    expect(primitive).toBeDefined();
    const positions = readAccessor(glb, primitive?.attributes.POSITION ?? -1);
    // 6 faces × 4 vertices, no vertex shared between faces.
    expect(positions).toHaveLength(24 * 3);
    // The wall is 10 cm × 10 cm × 1 cm.
    const extent = [0, 1, 2].map((axis) => {
      const values = positions.filter((_, index) => index % 3 === axis);
      return Math.max(...values) - Math.min(...values);
    });
    expect([...extent].sort((a, b) => a - b)).toEqual(
      [VOXEL, 10 * VOXEL, 10 * VOXEL].map((value) => expect.closeTo(value, 6)),
    );
  }
});

test('F5.2b the editor Box tool draws a solid slab that exports as 12 triangles', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center } = await viewportPoints(canvas);
  await page.keyboard.press('b');
  await page.mouse.move(center.x - 50, center.y - 20);
  await page.mouse.down();
  await page.mouse.move(center.x + 50, center.y - 20, { steps: 8 });
  await page.mouse.up();
  const text = await page.getByRole('contentinfo').innerText();
  const count = Number(/· (\d+) voxel/.exec(text)?.[1] ?? 0);
  expect(count).toBeGreaterThan(9);

  const exported = await exportGlbFile(page);
  await keep(exported.path, 'box-slab.glb');
  const glb = parseGlb(exported.bytes);
  expect(glb.json.meshes).toHaveLength(1);
  expect(triangleCount(glb, 0)).toBe(12);
  await page.screenshot({ path: `${EVIDENCE}/box-slab.png` });
});

test('F5.2c merging stops at colors, steps and holes', async ({ page }) => {
  // Two touching voxels of different colors: 5 faces each, nothing merges.
  await openScene(
    page,
    projectFile({
      colors: COLORS,
      voxels: [
        { x: 2, y: 0, z: 2, color: 1, step: 1 },
        { x: 3, y: 0, z: 2, color: 2, step: 1 },
      ],
    }),
  );
  let glb = parseGlb((await exportGlbFile(page)).bytes);
  expect(triangleCount(glb, 0)).toBe(20);

  // The same two voxels in two steps: one mesh each. The first keeps its 6 faces, the
  // second leaves out the face against the first, which is hidden whatever the step.
  await openScene(
    page,
    projectFile({
      colors: COLORS,
      voxels: [
        { x: 2, y: 0, z: 2, color: 1, step: 1 },
        { x: 3, y: 0, z: 2, color: 1, step: 2 },
      ],
    }),
  );
  glb = parseGlb((await exportGlbFile(page)).bytes);
  expect(glb.json.meshes).toHaveLength(2);
  expect(triangleCount(glb, 0)).toBe(12);
  expect(triangleCount(glb, 1)).toBe(10);

  // A 3×1×3 slab with the middle voxel missing: a ring of 8 voxels. By hand: 4 outer and
  // 4 inner side rectangles, plus the top and the bottom, each cut in 3 or 4 rectangles.
  const ring = block([2, 0, 2], [3, 1, 3], 1, 1).filter(
    (voxel) => !(voxel.x === 3 && voxel.z === 3),
  );
  await openScene(page, projectFile({ colors: COLORS, voxels: ring }));
  glb = parseGlb((await exportGlbFile(page)).bytes);
  const triangles = triangleCount(glb, 0);
  // 2 × (8 + 3 or 4 + 3 or 4) rectangles, against 64 triangles for one face per voxel side.
  expect(triangles).toBeGreaterThanOrEqual(28);
  expect(triangles).toBeLessThanOrEqual(32);
});

test('F5.3 vertex colors match the palette, for every voxel of a multicolor scene', async ({
  page,
}) => {
  // Isolated voxels (never touching), one palette color each, spread over three steps.
  const voxels: FileVoxel[] = [
    { x: 1, y: 0, z: 1, color: 1, step: 1 },
    { x: 4, y: 0, z: 1, color: 2, step: 1 },
    { x: 1, y: 0, z: 4, color: 3, step: 2 },
    { x: 4, y: 0, z: 4, color: 4, step: 2 },
    { x: 7, y: 0, z: 7, color: 5, step: 3 },
    { x: 9, y: 3, z: 9, color: 6, step: 3 },
  ];
  const size = { x: 16, y: 16, z: 16 };
  await openScene(page, projectFile({ colors: COLORS, voxels, size }));
  const exported = await exportGlbFile(page);
  await keep(exported.path, 'multicolor.glb');
  const glb = parseGlb(exported.bytes);

  expect(glb.json.meshes).toHaveLength(3);
  const seen = new Set<number>();
  for (const step of [1, 2, 3]) {
    const node = nodeOf(glb, step);
    const primitive = glb.json.meshes[node.mesh ?? -1]?.primitives[0];
    const positions = readAccessor(glb, primitive?.attributes.POSITION ?? -1);
    const colors = readAccessor(glb, primitive?.attributes.COLOR_0 ?? -1);
    expect(colors).toHaveLength(positions.length);
    const accessor = glb.json.accessors[primitive?.attributes.COLOR_0 ?? -1];
    expect(accessor?.type).toBe('VEC3');
    const translation = node.translation ?? [0, 0, 0];
    for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
      // Back to grid coordinates: the file is centered on the footprint of the grid.
      const grid = [0, 1, 2].map((axis) => {
        const meters = (positions[vertex * 3 + axis] ?? 0) + (translation[axis] ?? 0);
        return Math.round(
          meters / VOXEL + (axis === 0 ? size.x / 2 : axis === 2 ? size.z / 2 : 0),
        );
      });
      const owner = voxels.filter(
        (voxel) =>
          voxel.step === step &&
          grid[0] !== undefined &&
          grid[0] >= voxel.x &&
          grid[0] <= voxel.x + 1 &&
          (grid[1] ?? -1) >= voxel.y &&
          (grid[1] ?? -1) <= voxel.y + 1 &&
          (grid[2] ?? -1) >= voxel.z &&
          (grid[2] ?? -1) <= voxel.z + 1,
      );
      expect(owner, `vertex ${String(vertex)} of step ${String(step)}`).toHaveLength(1);
      const color = COLORS[owner[0]?.color ?? 0] ?? [0, 0, 0, 0];
      seen.add(owner[0]?.color ?? 0);
      [0, 1, 2].forEach((channel) => {
        expect(colors[vertex * 3 + channel]).toBeCloseTo(
          srgbToLinear(color[channel] ?? 0),
          5,
        );
      });
    }
  }
  expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
});

test('F5.3b a palette color edited in the editor is the color exported', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  await page.getByRole('gridcell', { name: /^Couleur 40,/ }).click();
  await editActiveColorHex(page, '#FF8000');
  await canvas.focus();
  await clickAndLeave(page, center, away);
  await expectFooter(page, '· 1 voxel');

  const glb = parseGlb((await exportGlbFile(page)).bytes);
  const primitive = glb.json.meshes[0]?.primitives[0];
  const colors = readAccessor(glb, primitive?.attributes.COLOR_0 ?? -1);
  expect(colors).toHaveLength(24 * 3);
  for (let vertex = 0; vertex < 24; vertex += 1) {
    expect(colors[vertex * 3]).toBeCloseTo(1, 5);
    expect(colors[vertex * 3 + 1]).toBeCloseTo(srgbToLinear(0x80), 5);
    expect(colors[vertex * 3 + 2]).toBeCloseTo(0, 5);
  }
});

test('F5.4 exporting an empty scene says so and produces no file', async ({ page }) => {
  await openEditor(page);
  let downloads = 0;
  page.on('download', () => {
    downloads += 1;
  });
  const emptySceneMessage = message(
    page,
    'status',
    'La scène est vide : rien à exporter.',
  );

  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  await expect(emptySceneMessage).toHaveCount(1);
  await page.waitForTimeout(1000);
  expect(downloads).toBe(0);
  await page.screenshot({ path: `${EVIDENCE}/empty-scene.png` });

  // Same when every voxel was undone, and with several (empty) steps.
  const canvas = page.locator('canvas');
  const { center, away } = await viewportPoints(canvas);
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 2 / 2 · 2 voxels');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectFooter(page, 'Étape 2 / 2 · 0 voxel');
  // The first message leaves the screen by itself after a few seconds. Once it is gone,
  // a message on screen can only be the answer to the second request, whatever time the
  // steps above took.
  await expect(emptySceneMessage).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).click();
  await expect(emptySceneMessage).toHaveCount(1);
  await page.waitForTimeout(800);
  expect(downloads).toBe(0);
});

test('F5.edge a step emptied in the middle leaves a gap in the numbering, not a shifted step', async ({
  page,
}) => {
  const voxels: FileVoxel[] = [
    { x: 3, y: 0, z: 3, color: 1, step: 1 },
    { x: 7, y: 0, z: 3, color: 3, step: 3 },
  ];
  await openScene(page, projectFile({ colors: COLORS, voxels, stepCount: 3 }));
  await expectFooter(page, 'Étape 3 / 3 · 2 voxels');
  const exported = await exportGlbFile(page);
  await keep(exported.path, 'gap-in-steps.glb');
  const glb = parseGlb(exported.bytes);

  expect(glb.json.nodes.map((node) => node.name)).toEqual(['step_0001', 'step_0003']);
  expect(glb.json.nodes.map((node) => node.extras?.step)).toEqual([1, 3]);
  expect(glb.json.scenes[0]?.extras).toMatchObject({ stepCount: 3 });
  await expect(message(page, 'status', 'exporté · 2 étapes')).toHaveCount(1);
});

test('F5.edge removing every voxel of the middle step in the editor leaves a gap in the export', async ({
  page,
}) => {
  const canvas = await openEditor(page);
  const { center, away } = await viewportPoints(canvas);
  // Elsewhere on the floor, out of the line of sight of the first two voxels.
  const elsewhere = { x: center.x + 150, y: center.y + 60 };
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, center, away);
  await page.keyboard.press('n');
  await clickAndLeave(page, elsewhere, away);
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');

  // Remove aims at the voxel laid last on the middle line: the one of step 2.
  await page.keyboard.press('e');
  await clickAndLeave(page, center, away);
  await expectFooter(page, 'Étape 3 / 3 · 2 voxels');
  await expect(
    page
      .getByRole('listbox', { name: 'Étapes' })
      .getByRole('option', { name: /^Étape 2, .*vide/ }),
  ).toBeVisible();

  const exported = await exportGlbFile(page);
  await keep(exported.path, 'gap-built-in-editor.glb');
  const glb = parseGlb(exported.bytes);
  expect(glb.json.nodes.map((node) => node.name)).toEqual(['step_0001', 'step_0003']);
  expect(glb.json.nodes.map((node) => node.extras?.step)).toEqual([1, 3]);
  expect(glb.json.scenes[0]?.extras).toMatchObject({ stepCount: 3 });
});

test('F5.edge double-clicking the menu item exports once and does not edit the scene underneath', async ({
  page,
}) => {
  await openScene(page, projectFile({ colors: COLORS, voxels: THREE_STEPS }));
  await expectFooter(page, '· 3 voxels');
  let downloads = 0;
  page.on('download', () => {
    downloads += 1;
  });

  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).dblclick();
  await page.waitForTimeout(1500);
  expect(downloads).toBe(1);
  // The second click of the double-click must not land on the 3D view below the menu.
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');

  // The same with two fast presses of Enter on the focused item.
  await page.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: '.glb avec étapes' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  expect(downloads).toBe(2);
  await expectFooter(page, 'Étape 3 / 3 · 3 voxels');
});

test('F5.edge the exported file is well formed: bounds, indices, normals and winding', async ({
  page,
}) => {
  const voxels = [
    ...block([1, 0, 1], [3, 2, 2], 1, 1),
    ...block([6, 0, 6], [2, 2, 2], 2, 2),
    { x: 12, y: 5, z: 12, color: 3, step: 4 },
  ];
  await openScene(page, projectFile({ colors: COLORS, voxels }));
  const exported = await exportGlbFile(page);
  const glb = parseGlb(exported.bytes);

  // Container: chunks fit the declared length, JSON chunk is padded to 4 bytes.
  expect(exported.bytes.readUInt32LE(12) % 4).toBe(0);
  expect(glb.json.nodes).toHaveLength(3);
  for (const accessor of glb.json.accessors) {
    const view = glb.json.bufferViews[accessor.bufferView];
    expect(view).toBeDefined();
    expect((view?.byteOffset ?? 0) + (view?.byteLength ?? 0)).toBeLessThanOrEqual(
      glb.bin.length,
    );
  }
  for (const mesh of glb.json.meshes) {
    const primitive = mesh.primitives[0];
    const positions = readAccessor(glb, primitive?.attributes.POSITION ?? -1);
    const normals = readAccessor(glb, primitive?.attributes.NORMAL ?? -1);
    const indices = readAccessor(glb, primitive?.indices ?? -1);
    const vertexCount = positions.length / 3;
    expect(primitive?.mode ?? 4).toBe(4);
    expect(indices.length % 3).toBe(0);
    expect(Math.max(...indices)).toBeLessThan(vertexCount);

    // Declared min/max of POSITION are the real ones.
    const accessor = glb.json.accessors[primitive?.attributes.POSITION ?? -1];
    [0, 1, 2].forEach((axis) => {
      const values = positions.filter((_, index) => index % 3 === axis);
      expect(accessor?.min?.[axis]).toBeCloseTo(Math.min(...values), 6);
      expect(accessor?.max?.[axis]).toBeCloseTo(Math.max(...values), 6);
    });

    // Each triangle winds counter-clockwise seen from outside: its geometric normal
    // points the way the stored normal does, and the stored normal has length 1.
    for (let triangle = 0; triangle < indices.length; triangle += 3) {
      const [a, b, c] = [
        indices[triangle],
        indices[triangle + 1],
        indices[triangle + 2],
      ].map((index) =>
        [0, 1, 2].map((axis) => positions[(index ?? 0) * 3 + axis] ?? 0),
      ) as [number[], number[], number[]];
      const u = [0, 1, 2].map((axis) => (b[axis] ?? 0) - (a[axis] ?? 0));
      const v = [0, 1, 2].map((axis) => (c[axis] ?? 0) - (a[axis] ?? 0));
      const cross = [
        (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
        (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
        (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
      ];
      const stored = [0, 1, 2].map(
        (axis) => normals[(indices[triangle] ?? 0) * 3 + axis] ?? 0,
      );
      const dot = cross.reduce(
        (sum, value, axis) => sum + value * (stored[axis] ?? 0),
        0,
      );
      expect(dot).toBeGreaterThan(0);
      const length = Math.hypot(...stored);
      expect(Math.abs(length - 1)).toBeLessThan(EPSILON * 10);
    }
  }
});

test('F5.edge origin and position: a voxel lands where the grid says, y up, centered on the footprint', async ({
  page,
}) => {
  // A 20×8×12 grid; one voxel at the origin corner and one at the far corner.
  await openScene(
    page,
    projectFile({
      colors: COLORS,
      size: { x: 20, y: 8, z: 12 },
      voxels: [
        { x: 0, y: 0, z: 0, color: 1, step: 1 },
        { x: 19, y: 7, z: 11, color: 2, step: 2 },
      ],
    }),
  );
  const glb = parseGlb((await exportGlbFile(page)).bytes);
  const first = nodeOf(glb, 1).translation ?? [];
  const second = nodeOf(glb, 2).translation ?? [];
  // Centers of the voxels, in meters, from the center of the footprint, on the floor.
  expect(first[0]).toBeCloseTo((0.5 - 10) * VOXEL, 6);
  expect(first[1]).toBeCloseTo(0.5 * VOXEL, 6);
  expect(first[2]).toBeCloseTo((0.5 - 6) * VOXEL, 6);
  expect(second[0]).toBeCloseTo((19.5 - 10) * VOXEL, 6);
  expect(second[1]).toBeCloseTo(7.5 * VOXEL, 6);
  expect(second[2]).toBeCloseTo((11.5 - 6) * VOXEL, 6);
});

test('F5.edge a large scene (64³ filled with 16 steps) exports without freezing the page', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const voxels: FileVoxel[] = [];
  for (let step = 1; step <= 16; step += 1) {
    // One 64×1×64 layer per step, filled: 4096 voxels each, 65 536 in total.
    voxels.push(...block([0, step - 1, 0], [64, 1, 64], (step % 6) + 1, step));
  }
  await openScene(
    page,
    projectFile({ colors: COLORS, voxels, size: { x: 64, y: 64, z: 64 } }),
  );
  await expectFooter(page, '65 536 voxels');
  const started = Date.now();
  const exported = await exportGlbFile(page);
  const seconds = (Date.now() - started) / 1000;
  const glb = parseGlb(exported.bytes);
  expect(glb.json.meshes).toHaveLength(16);
  // Each layer is a plain slab of one color: 12 triangles, 10 for the layers that rest on
  // another one (their bottom face is hidden).
  expect(triangleCount(glb, 0)).toBe(12);
  for (let mesh = 1; mesh < 16; mesh += 1) expect(triangleCount(glb, mesh)).toBe(10);
  console.log(
    `large export: ${String(seconds)} s, ${String(exported.bytes.length)} bytes`,
  );
  expect(seconds).toBeLessThan(10);
  // The page still answers.
  await page.keyboard.press('e');
});
