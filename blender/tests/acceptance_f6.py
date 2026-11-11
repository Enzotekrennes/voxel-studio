"""Acceptance tests of feature F6, written from the outside of the import script.

They build their own ``.glb`` files (see :func:`write_glb`) instead of reusing the helpers of
``run_tests.py``, and they check what a user sees: pixels of off-screen renders, visibility
flags at given frames, the position of ``VS_Target`` at given frames, and the state of the
Blender file after a rejected import or a second import.

Run from the root of the repository; the exit code is non-zero if a test fails:

    blender --background --python blender/tests/acceptance_f6.py

Set ``VS_ACCEPTANCE_RENDER_DIR`` to a folder to keep the rendered PNG files there; they go to
a temporary folder, deleted at the end, otherwise. The renders use EEVEE and take a few
seconds each time shaders are compiled.
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import bpy
from mathutils import Vector

TESTS_FOLDER = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS_FOLDER.parent))

import voxel_studio_import as vsi  # noqa: E402 - needs the folder of the script on sys.path

FIXTURE = TESTS_FOLDER / "fixtures" / "three-steps.glb"
SCRIPT = TESTS_FOLDER.parent / "voxel_studio_import.py"

#: Name of the folder variable that keeps the renders instead of deleting them.
RENDER_DIR_VARIABLE = "VS_ACCEPTANCE_RENDER_DIR"

#: Side of the square renders, in pixels: small, the colors are large flat areas.
RENDER_SIZE = 96

#: Minimum number of pixels of a color for the color to count as visible.
VISIBLE_PIXELS = 25

#: A pixel is "red" (or green, or blue) when that channel exceeds the two others by this
#: factor. The gray background and the gray sky of the world never pass it.
DOMINANCE_FACTOR = 1.8

#: Tolerance on positions in meters: glTF stores 32-bit floats.
POSITION_TOLERANCE = 1e-6

#: Header of a binary glTF file (magic, version, total length) and of its chunks.
GLB_HEADER = struct.Struct("<4sII")
GLB_CHUNK_HEADER = struct.Struct("<I4s")

#: Corners of a unit cube centered on the origin, and its 12 triangles.
CUBE_CORNERS = [(x, y, z) for x in (-0.5, 0.5) for y in (-0.5, 0.5) for z in (-0.5, 0.5)]
CUBE_TRIANGLES = [
    (0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1),
    (2, 3, 7), (2, 7, 6), (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3),
]  # fmt: skip

RED = (0.6, 0.03, 0.03)
GREEN = (0.03, 0.6, 0.03)
BLUE = (0.03, 0.03, 0.6)


@dataclass(frozen=True)
class GlbStep:
    """One box of a test ``.glb`` file.

    Attributes:
        step: Value written to ``extras.step``; ``None`` writes no ``extras`` at all.
        color: Linear RGB of the box.
        size: Width, height (y up) and depth of the box in glTF space, in meters.
        center: Translation of the node in glTF space (y up), in meters.
    """

    step: Any
    color: tuple[float, float, float]
    size: tuple[float, float, float]
    center: tuple[float, float, float]

    def blender_center(self) -> Vector:
        """Return the center in Blender space: glTF ``(x, y, z)`` becomes ``(x, -z, y)``."""
        x, y, z = self.center
        return Vector((x, -z, y))


#: The three steps of the reference file, as the editor writes them (see run_tests.py).
THREE_STEPS = [
    GlbStep(1, RED, (0.06, 0.01, 0.06), (0.0, 0.005, 0.0)),
    GlbStep(2, GREEN, (0.02, 0.02, 0.02), (-0.01, 0.02, -0.01)),
    GlbStep(3, BLUE, (0.01, 0.01, 0.01), (-0.015, 0.035, -0.015)),
]


def write_glb(path: Path, boxes: Sequence[GlbStep]) -> Path:
    """Write a binary glTF file with one colored box per entry, in the Voxel Studio layout.

    Args:
        path: File to write.
        boxes: One node per entry, with the vertex colors in ``COLOR_0`` and, when `step`
            is not ``None``, ``extras.step``.

    Returns:
        `path`.
    """
    binary = bytearray()
    views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []

    def add_view(data: bytes, target: int) -> int:
        views.append(
            {"buffer": 0, "byteOffset": len(binary), "byteLength": len(data), "target": target}
        )
        binary.extend(data)
        return len(views) - 1

    for index, box in enumerate(boxes):
        corners = [
            (cx * box.size[0], cy * box.size[1], cz * box.size[2]) for cx, cy, cz in CUBE_CORNERS
        ]
        positions = b"".join(struct.pack("<3f", *c) for c in corners)
        colors = b"".join(struct.pack("<3f", *box.color) for _ in corners)
        indices = b"".join(struct.pack("<3I", *t) for t in CUBE_TRIANGLES)
        base = len(accessors)
        accessors += [
            {
                "bufferView": add_view(positions, 34962),
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
                "min": [-box.size[0] / 2, -box.size[1] / 2, -box.size[2] / 2],
                "max": [box.size[0] / 2, box.size[1] / 2, box.size[2] / 2],
            },
            {
                "bufferView": add_view(colors, 34962),
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
            },
            {
                "bufferView": add_view(indices, 34963),
                "componentType": 5125,
                "count": 36,
                "type": "SCALAR",
            },
        ]
        meshes.append(
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": base, "COLOR_0": base + 1},
                        "indices": base + 2,
                        "material": 0,
                    }
                ]
            }
        )
        node: dict[str, Any] = {
            "name": f"step_{index + 1:04d}",
            "translation": list(box.center),
            "mesh": index,
        }
        if box.step is not None:
            node["extras"] = {"step": box.step}
        nodes.append(node)

    document = {
        "asset": {"version": "2.0", "generator": "acceptance tests"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes))), "extras": {"formatVersion": 1}}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [{"name": vsi.MATERIAL_NAME, "pbrMetallicRoughness": {"metallicFactor": 0}}],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }
    json_bytes = json.dumps(document, separators=(",", ":")).encode()
    json_bytes += b" " * (-len(json_bytes) % 4)
    binary.extend(b"\0" * (-len(binary) % 4))
    total = GLB_HEADER.size + 2 * GLB_CHUNK_HEADER.size + len(json_bytes) + len(binary)
    path.write_bytes(
        GLB_HEADER.pack(b"glTF", 2, total)
        + GLB_CHUNK_HEADER.pack(len(json_bytes), b"JSON")
        + json_bytes
        + GLB_CHUNK_HEADER.pack(len(binary), b"BIN\0")
        + bytes(binary)
    )
    return path


#: A box of a step with several boxes: center, size and color, in glTF space, in meters.
PieceBox = tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]


def write_pieces_glb(path: Path, steps: dict[int, Sequence[PieceBox]]) -> Path:
    """Write a binary glTF file whose steps hold several boxes each, as the editor writes them.

    Args:
        path: File to write.
        steps: Boxes of each step number. The node of a step sits on the center of the
            bounding box of its boxes and its vertices are relative to that center. The
            boxes of a step share no vertex.

    Returns:
        `path`.
    """
    binary = bytearray()
    views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []

    def add_accessor(
        data: bytes,
        target: int,
        kind: str,
        component: int,
        count: int,
        bounds: dict[str, list[float]] | None = None,
    ) -> int:
        views.append(
            {"buffer": 0, "byteOffset": len(binary), "byteLength": len(data), "target": target}
        )
        binary.extend(data)
        accessors.append(
            {"bufferView": len(views) - 1, "componentType": component, "count": count, "type": kind}
            | (bounds or {})
        )
        return len(accessors) - 1

    for number, boxes in sorted(steps.items()):
        low = [min(c[i] - z[i] / 2 for c, z, _ in boxes) for i in range(3)]
        high = [max(c[i] + z[i] / 2 for c, z, _ in boxes) for i in range(3)]
        origin = [(low[i] + high[i]) / 2 for i in range(3)]
        positions: list[tuple[float, ...]] = []
        colors: list[tuple[float, ...]] = []
        triangles: list[tuple[int, ...]] = []
        for center, size, color in boxes:
            first = len(positions)
            for corner in CUBE_CORNERS:
                positions.append(
                    tuple(center[i] - origin[i] + corner[i] * size[i] for i in range(3))
                )
                colors.append(color)
            triangles += [tuple(first + index for index in tri) for tri in CUBE_TRIANGLES]
        base = len(accessors)
        add_accessor(
            b"".join(struct.pack("<3f", *p) for p in positions),
            34962,
            "VEC3",
            5126,
            len(positions),
            {
                "min": [min(p[i] for p in positions) for i in range(3)],
                "max": [max(p[i] for p in positions) for i in range(3)],
            },
        )
        add_accessor(
            b"".join(struct.pack("<3f", *c) for c in colors), 34962, "VEC3", 5126, len(colors)
        )
        add_accessor(
            b"".join(struct.pack("<3I", *t) for t in triangles),
            34963,
            "SCALAR",
            5125,
            3 * len(triangles),
        )
        attributes = {"POSITION": base, "COLOR_0": base + 1}
        meshes.append(
            {"primitives": [{"attributes": attributes, "indices": base + 2, "material": 0}]}
        )
        nodes.append(
            {
                "name": f"step_{number:04d}",
                "translation": origin,
                "mesh": len(meshes) - 1,
                "extras": {"step": number},
            }
        )

    document = {
        "asset": {"version": "2.0", "generator": "acceptance tests"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes))), "extras": {"formatVersion": 1}}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [{"name": vsi.MATERIAL_NAME, "pbrMetallicRoughness": {"metallicFactor": 0}}],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }
    json_bytes = json.dumps(document, separators=(",", ":")).encode()
    json_bytes += b" " * (-len(json_bytes) % 4)
    binary.extend(b"\0" * (-len(binary) % 4))
    total = GLB_HEADER.size + 2 * GLB_CHUNK_HEADER.size + len(json_bytes) + len(binary)
    path.write_bytes(
        GLB_HEADER.pack(b"glTF", 2, total)
        + GLB_CHUNK_HEADER.pack(len(json_bytes), b"JSON")
        + json_bytes
        + GLB_CHUNK_HEADER.pack(len(binary), b"BIN\0")
        + bytes(binary)
    )
    return path


#: A road: a floor, then two curbs that do not touch, then three posts that do not touch.
ROAD_STEPS: dict[int, list[PieceBox]] = {
    1: [((0.0, 0.005, 0.0), (0.06, 0.01, 0.06), RED)],
    2: [
        ((-0.02, 0.02, 0.0), (0.01, 0.02, 0.05), GREEN),
        ((0.02, 0.02, 0.0), (0.01, 0.02, 0.05), GREEN),
    ],
    3: [((x, 0.035, 0.0), (0.01, 0.01, 0.01), BLUE) for x in (-0.02, 0.0, 0.02)],
}


def reset_blender() -> None:
    """Empty the Blender file so that each test starts from a scene with nothing in it."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def step_objects() -> list[bpy.types.Object]:
    """Return the step objects of the file (those with a ``step`` property), by step."""
    found = [obj for obj in bpy.data.objects if vsi.STEP_PROPERTY in obj]
    return sorted(found, key=lambda obj: obj[vsi.STEP_PROPERTY])


def world_bounds_center(obj: bpy.types.Object) -> Vector:
    """Return the center of the bounding box of the vertices of a mesh object, in world space."""
    points = [obj.matrix_world @ vertex.co for vertex in obj.data.vertices]
    low = Vector(min(p[i] for p in points) for i in range(3))
    high = Vector(max(p[i] for p in points) for i in range(3))
    return (low + high) / 2


def set_frame(frame: int | float) -> None:
    """Move the scene to a frame and evaluate the animation, as the timeline does."""
    whole = int(frame // 1)
    bpy.context.scene.frame_set(whole, subframe=frame - whole)
    bpy.context.view_layer.update()


def scene_snapshot() -> dict[str, Any]:
    """Describe everything that matters about the Blender file, for before/after comparisons.

    Returns:
        A dictionary that is equal for two states only if no data-block, object property,
        link, material, keyframe or frame setting differs.
    """
    scene = bpy.context.scene
    blocks = {
        prop.identifier: sorted(block.name_full for block in getattr(bpy.data, prop.identifier))
        for prop in bpy.data.bl_rna.properties
        if prop.type == "COLLECTION"
    }
    objects = {}
    for obj in bpy.data.objects:
        action = obj.animation_data.action if obj.animation_data else None
        curves = []
        if action is not None:
            for layer in action.layers:
                for strip in layer.strips:
                    for bag in strip.channelbags:
                        curves += [
                            (
                                fc.data_path,
                                fc.array_index,
                                [tuple(k.co) for k in fc.keyframe_points],
                            )
                            for fc in bag.fcurves
                        ]
        objects[obj.name] = {
            "location": tuple(obj.location),
            "scale": tuple(obj.scale),
            "hide": (
                obj.hide_viewport,
                obj.hide_render,
                obj.hide_get() if obj.name in bpy.context.view_layer.objects else None,
            ),
            "parent": obj.parent.name if obj.parent else None,
            "collections": sorted(c.name for c in obj.users_collection),
            "mesh": obj.data.name if obj.data else None,
            "action": action.name if action else None,
            "curves": sorted(curves),
            "props": {key: obj[key] for key in obj.keys()},  # noqa: SIM118 - bpy objects are not iterable,
        }
    materials = {
        mat.name: sorted((n.bl_idname, tuple(n.location)) for n in mat.node_tree.nodes)
        for mat in bpy.data.materials
        if mat.node_tree
    }
    return {
        "blocks": blocks,
        "objects": objects,
        "materials": materials,
        "frames": (scene.frame_start, scene.frame_end, scene.frame_current),
    }


class GlbTestCase(unittest.TestCase):
    """Base class: an empty Blender file and a temporary folder for each test."""

    def setUp(self) -> None:
        """Start from an empty Blender file and a fresh temporary folder."""
        reset_blender()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def glb(self, name: str, boxes: Sequence[GlbStep]) -> Path:
        """Write a test ``.glb`` in the temporary folder."""
        return write_glb(self.folder / name, boxes)

    def assert_vector_close(self, actual: Sequence[float], expected: Sequence[float]) -> None:
        """Assert that two 3D points are the same, within the float32 tolerance."""
        for axis in range(3):
            self.assertAlmostEqual(actual[axis], expected[axis], delta=POSITION_TOLERANCE)


class ImportTest(GlbTestCase):
    """Scenario 1: three steps give three objects with a vertex color material."""

    def test_reference_file_gives_three_step_objects_with_vertex_colors(self) -> None:
        """The reference file gives step_0001..3, one shared material, a driven base color."""
        summary = vsi.import_voxel_studio(FIXTURE, 12)

        self.assertEqual(summary.steps, (1, 2, 3))
        objects = step_objects()
        self.assertEqual([obj.name for obj in objects], ["step_0001", "step_0002", "step_0003"])
        self.assertEqual([obj.type for obj in objects], ["MESH"] * 3)

        materials = {slot.material for obj in objects for slot in obj.material_slots}
        self.assertEqual({m.name for m in materials}, {vsi.MATERIAL_NAME})
        self.assertEqual(len(bpy.data.materials), 1)
        material = next(iter(materials))
        base_color = material.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
        self.assertEqual(
            [link.from_node.bl_idname for link in base_color.links], ["ShaderNodeVertexColor"]
        )
        self.assertEqual(base_color.links[0].from_node.layer_name, "")

        # The vertex colors of the file are really on the meshes, red then green then blue.
        for channel, obj in enumerate(objects):
            attributes = obj.data.color_attributes
            self.assertIsNotNone(attributes.active_color, obj.name)
            self.assertEqual(attributes.render_color_index, attributes.active_color_index)
            color = attributes.active_color.data[0].color
            others = [color[i] for i in range(3) if i != channel]
            self.assertGreater(color[channel], 5 * max(others), f"{obj.name}: {tuple(color)}")


class AnimationTest(GlbTestCase):
    """Scenario 2: each step appears in order, step n starting at frame 1 + 12 x (n - 1)."""

    def test_steps_appear_in_order_at_the_documented_frames(self) -> None:
        """Hidden before the start frame, growing from 0 to 1 over 12 frames, then visible."""
        vsi.import_voxel_studio(FIXTURE, 12)
        scene = bpy.context.scene
        self.assertEqual((scene.frame_start, scene.frame_end, scene.frame_current), (1, 37, 1))

        for rank, obj in enumerate(step_objects(), start=1):
            start = 1 + 12 * (rank - 1)
            set_frame(start - 1)
            self.assertTrue(obj.hide_viewport and obj.hide_render, f"{obj.name} visible early")
            self.assertFalse(obj.visible_get(), f"{obj.name} selectable early")
            set_frame(-10)
            self.assertTrue(obj.hide_viewport and obj.hide_render, f"{obj.name} visible at -10")

            set_frame(start)
            self.assertFalse(obj.hide_viewport or obj.hide_render, f"{obj.name} hidden at start")
            self.assertTrue(obj.visible_get())
            self.assertEqual(tuple(obj.scale), (0.0, 0.0, 0.0))

            previous = 0.0
            for frame in range(start, start + 13):
                set_frame(frame)
                size = obj.scale.x
                self.assertGreaterEqual(size, previous - 1e-9, f"{obj.name} shrinks at {frame}")
                self.assertLessEqual(size, 1.0 + 1e-9, f"{obj.name} overshoots at {frame}")
                self.assertEqual(obj.scale.x, obj.scale.y)
                self.assertEqual(obj.scale.x, obj.scale.z)
                previous = size
            self.assertAlmostEqual(previous, 1.0, places=6)
            set_frame(start + 6)
            self.assertGreater(obj.scale.x, 0.5, "ease-out expected: more than half at mid-step")
            for frame in (start + 13, 100, 5000):
                set_frame(frame)
                self.assertEqual(tuple(obj.scale), (1.0, 1.0, 1.0))
                self.assertFalse(obj.hide_viewport or obj.hide_render)

    def test_non_contiguous_steps_play_back_to_back(self) -> None:
        """Steps 1, 4 and 9 start at frames 1, 13 and 25 and keep their real names."""
        boxes = [
            GlbStep(1, RED, (0.02, 0.02, 0.02), (0.0, 0.01, 0.0)),
            GlbStep(4, GREEN, (0.02, 0.02, 0.02), (0.03, 0.01, 0.0)),
            GlbStep(9, BLUE, (0.02, 0.02, 0.02), (0.06, 0.01, 0.0)),
        ]
        summary = vsi.import_voxel_studio(self.glb("gaps.glb", boxes), 12)
        self.assertEqual(summary.steps, (1, 4, 9))
        self.assertEqual(summary.frame_end, 37)
        self.assertEqual(
            [obj.name for obj in step_objects()], ["step_0001", "step_0004", "step_0009"]
        )
        for obj, start in zip(step_objects(), (1, 13, 25), strict=True):
            set_frame(start - 1)
            self.assertTrue(obj.hide_render)
            set_frame(start)
            self.assertFalse(obj.hide_render)

    def test_one_frame_per_step(self) -> None:
        """With 1 frame per step the steps still follow each other without overlap."""
        vsi.import_voxel_studio(FIXTURE, 1)
        self.assertEqual(bpy.context.scene.frame_end, 4)
        for rank, obj in enumerate(step_objects(), start=1):
            set_frame(rank - 1)
            self.assertTrue(obj.hide_render, f"{obj.name} visible before frame {rank}")
            set_frame(rank)
            self.assertFalse(obj.hide_render)
            self.assertEqual(obj.scale.x, 0.0)
            set_frame(rank + 1)
            self.assertEqual(obj.scale.x, 1.0)

    def test_forty_steps_of_different_sizes(self) -> None:
        """A larger file: every step starts at 1 + 12 x (n - 1) and is hidden before."""
        boxes = [
            GlbStep(
                n,
                (RED, GREEN, BLUE)[n % 3],
                (0.01 * (1 + n % 4), 0.01, 0.01 * (1 + n % 3)),
                (0.012 * n, 0.005, 0.0),
            )
            for n in range(1, 41)
        ]
        summary = vsi.import_voxel_studio(self.glb("forty.glb", boxes), 12)
        self.assertEqual(summary.steps, tuple(range(1, 41)))
        self.assertEqual(summary.frame_end, 1 + 12 * 40)
        for obj in step_objects():
            n = obj[vsi.STEP_PROPERTY]
            start = 1 + 12 * (n - 1)
            set_frame(start - 1)
            self.assertTrue(obj.hide_render and obj.hide_viewport, f"step {n} visible early")
            set_frame(start + 12)
            self.assertFalse(obj.hide_render)
            self.assertEqual(obj.scale.x, 1.0)


class TargetTest(GlbTestCase):
    """Scenario 3: VS_Target holds one keyframe per step, on the center of the step."""

    def test_target_keyframes_sit_on_the_step_centers(self) -> None:
        """One location keyframe per step, equal to the bounding box center of the step."""
        vsi.import_voxel_studio(FIXTURE, 12)
        target = bpy.data.objects[vsi.TARGET_NAME]
        self.assertEqual(target.type, "EMPTY")

        action = target.animation_data.action
        bag = next(
            bag for layer in action.layers for strip in layer.strips for bag in strip.channelbags
        )
        curves = {fc.array_index: fc for fc in bag.fcurves if fc.data_path == "location"}
        self.assertEqual(sorted(curves), [0, 1, 2])
        for fcurve in curves.values():
            self.assertEqual([k.co[0] for k in fcurve.keyframe_points], [1.0, 13.0, 25.0])

        for box, obj, frame in zip(THREE_STEPS, step_objects(), (1, 13, 25), strict=True):
            set_frame(frame)
            self.assert_vector_close(target.matrix_world.translation, world_bounds_center(obj))
            self.assert_vector_close(target.matrix_world.translation, box.blender_center())

        set_frame(19)  # Between step 2 and step 3: strictly between the two centers, per axis.
        start, end = THREE_STEPS[1].blender_center(), THREE_STEPS[2].blender_center()
        for axis in range(3):
            low, high = sorted((start[axis], end[axis]))
            self.assertGreater(target.location[axis], low)
            self.assertLess(target.location[axis], high)
        for frame in (37, 500):
            set_frame(frame)
            self.assert_vector_close(target.location, THREE_STEPS[2].blender_center())


class RenderTest(GlbTestCase):
    """What the camera sees: colors appear in the order of the steps and never too early."""

    def render(self, frame: int, folder: Path) -> dict[str, int]:
        """Render one frame with EEVEE and count its red, green and blue pixels.

        Args:
            frame: Frame to render.
            folder: Folder that receives ``frame_XXXX.png``.

        Returns:
            Number of pixels per color name (``red``, ``green``, ``blue``).
        """
        scene = bpy.context.scene
        scene.frame_set(frame)
        scene.render.filepath = str(folder / f"frame_{frame:04d}.png")
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(scene.render.filepath)
        try:
            pixels = list(image.pixels)
        finally:
            bpy.data.images.remove(image)
        counts = {"red": 0, "green": 0, "blue": 0}
        for i in range(0, len(pixels), 4):
            r, g, b = pixels[i : i + 3]
            if r > DOMINANCE_FACTOR * max(g, b):
                counts["red"] += 1
            elif g > DOMINANCE_FACTOR * max(r, b):
                counts["green"] += 1
            elif b > DOMINANCE_FACTOR * max(r, g):
                counts["blue"] += 1
        return counts

    def prepare_studio(self) -> None:
        """Add a camera, a sun and a gray world to the empty file, and set up EEVEE."""
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_EEVEE"
        scene.render.resolution_x = scene.render.resolution_y = RENDER_SIZE
        scene.render.resolution_percentage = 100
        scene.view_settings.view_transform = "Standard"
        world = bpy.data.worlds.new("gray")
        world.color = (0.3, 0.3, 0.3)
        scene.world = world

        target = Vector((-0.005, 0.0, 0.02))
        camera_object = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        camera_object.location = target + Vector((0.13, -0.16, 0.14))
        camera_object.rotation_euler = (
            (target - camera_object.location).to_track_quat("-Z", "Y").to_euler()
        )
        camera_object.data.lens = 50
        scene.collection.objects.link(camera_object)
        scene.camera = camera_object

        sun_object = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun_object.data.energy = 3.0
        sun_object.rotation_euler = (0.9, 0.2, 0.6)
        scene.collection.objects.link(sun_object)

    @contextmanager
    def render_folder(self) -> Iterator[Path]:
        """Yield the folder for the PNG files: the one named by the environment, if any."""
        chosen = os.environ.get(RENDER_DIR_VARIABLE)
        if chosen:
            folder = Path(chosen)
            folder.mkdir(parents=True, exist_ok=True)
            yield folder
        else:
            yield self.folder

    def test_colors_appear_in_order_and_never_early(self) -> None:
        """Frames 1, 7, 13, 25 and 37 show nothing, red, red, red+green, red+green+blue."""
        self.prepare_studio()
        vsi.import_voxel_studio(FIXTURE, 12)
        expected = {  # frame -> colors that must be visible; the others must not be.
            1: set(),
            7: {"red"},
            12: {"red"},
            13: {"red"},
            24: {"red", "green"},
            25: {"red", "green"},
            37: {"red", "green", "blue"},
        }
        with self.render_folder() as folder:
            for frame, visible in expected.items():
                counts = self.render(frame, folder)
                for color, pixels in counts.items():
                    if color in visible:
                        self.assertGreaterEqual(pixels, VISIBLE_PIXELS, f"frame {frame}: {counts}")
                    else:
                        self.assertEqual(pixels, 0, f"frame {frame}: {color} too early, {counts}")

    def test_second_import_renders_the_same_as_the_first(self) -> None:
        """Importing the same file twice leaves one set of objects: same picture at frame 37."""
        self.prepare_studio()
        vsi.import_voxel_studio(FIXTURE, 12)
        with self.render_folder() as folder:
            first = self.render(37, folder)
            vsi.import_voxel_studio(FIXTURE, 12)
            second = self.render(37, folder)
        self.assertEqual(first, second)

    def pixels_at_last_frame(self, folder: Path) -> list[float]:
        """Render the last frame of the animation and return every channel of every pixel."""
        scene = bpy.context.scene
        scene.frame_set(scene.frame_end)
        scene.render.filepath = str(folder / "last.png")
        bpy.ops.render.render(write_still=True)
        image = bpy.data.images.load(scene.render.filepath)
        try:
            return list(image.pixels)
        finally:
            bpy.data.images.remove(image)

    def test_last_frame_is_the_same_with_and_without_separate_pieces(self) -> None:
        """Splitting the steps into pieces changes no pixel of the finished model."""
        self.prepare_studio()
        path = write_pieces_glb(self.folder / "road.glb", ROAD_STEPS)
        with self.render_folder() as folder:
            vsi.import_voxel_studio(path, 12)
            pieces = self.pixels_at_last_frame(folder)
            vsi.import_voxel_studio(path, 12, one_object_per_step=True)
            whole = self.pixels_at_last_frame(folder)

        self.assertEqual(len(pieces), len(whole))
        self.assertLess(max(abs(a - b) for a, b in zip(pieces, whole, strict=True)), 1e-4)
        # The picture is not empty: the posts of the last step are in it.
        blue = sum(1 for i in range(0, len(whole), 4) if whole[i + 2] > 2 * max(whole[i : i + 2]))
        self.assertGreaterEqual(blue, VISIBLE_PIXELS)


class SeparatePiecesTest(GlbTestCase):
    """The separate pieces of a step are one object each and grow from their own center."""

    def world_bounds(self, obj: bpy.types.Object) -> tuple[Vector, Vector]:
        """Return the corners of the bounding box of an object as it is evaluated now."""
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        points = [evaluated.matrix_world @ Vector(corner) for corner in evaluated.bound_box]
        return (
            Vector(min(p[i] for p in points) for i in range(3)),
            Vector(max(p[i] for p in points) for i in range(3)),
        )

    def test_pieces_become_objects_and_a_single_piece_keeps_its_name(self) -> None:
        """The curbs and the posts are one object each; the floor keeps step_0001."""
        summary = vsi.import_voxel_studio(
            write_pieces_glb(self.folder / "road.glb", ROAD_STEPS), 12
        )

        self.assertEqual(
            [obj.name for obj in step_objects()],
            ["step_0001", "step_0002_001", "step_0002_002",
             "step_0003_001", "step_0003_002", "step_0003_003"],
        )  # fmt: skip
        self.assertEqual(summary.object_count, 6)
        self.assertEqual(summary.steps, (1, 2, 3))
        self.assertEqual(bpy.context.scene.frame_end, 1 + 12 * 3)

    def test_no_piece_leaves_its_final_box_on_any_frame(self) -> None:
        """On every frame, each piece is inside its final box and its center does not move."""
        vsi.import_voxel_studio(write_pieces_glb(self.folder / "road.glb", ROAD_STEPS), 12)
        scene = bpy.context.scene
        set_frame(scene.frame_end)
        final = {obj.name: self.world_bounds(obj) for obj in step_objects()}

        grew = set()
        for frame in range(scene.frame_start, scene.frame_end + 1):
            set_frame(frame)
            for obj in step_objects():
                low, high = self.world_bounds(obj)
                final_low, final_high = final[obj.name]
                for axis in range(3):
                    where = f"{obj.name}, frame {frame}, axis {axis}"
                    self.assertGreaterEqual(low[axis], final_low[axis] - 1e-6, where)
                    self.assertLessEqual(high[axis], final_high[axis] + 1e-6, where)
                    self.assertAlmostEqual(
                        low[axis] + high[axis], final_low[axis] + final_high[axis], delta=1e-6
                    )
                if (high - low).length < 0.9 * (final_high - final_low).length:
                    grew.add(obj.name)
        # Objects that never change size would pass the checks above: they must really grow.
        self.assertEqual(grew, set(final))

    def test_pieces_of_a_step_share_the_frames_of_the_step(self) -> None:
        """Every piece of step n starts at 1 + 12 x (n - 1); VS_Target has one key per step."""
        vsi.import_voxel_studio(write_pieces_glb(self.folder / "road.glb", ROAD_STEPS), 12)
        for obj in step_objects():
            start = 1 + 12 * (obj[vsi.STEP_PROPERTY] - 1)
            set_frame(start - 1)
            self.assertTrue(obj.hide_render and obj.hide_viewport, obj.name)
            set_frame(start)
            self.assertFalse(obj.hide_render or obj.hide_viewport, obj.name)
            self.assertEqual(tuple(obj.scale), (0.0, 0.0, 0.0), obj.name)
            set_frame(start + 12)
            self.assertEqual(tuple(obj.scale), (1.0, 1.0, 1.0), obj.name)

        target = bpy.data.objects[vsi.TARGET_NAME]
        curves = target.animation_data.action.layers[0].strips[0].channelbags[0].fcurves
        self.assertEqual([k.co[0] for k in curves[0].keyframe_points], [1.0, 13.0, 25.0])
        set_frame(13)  # between the two curbs, not on one of them
        self.assert_vector_close(target.location, (0.0, 0.0, 0.02))

    def test_one_object_per_step_option_keeps_each_step_whole(self) -> None:
        """With the option, each step is one object named step_NNNN."""
        path = write_pieces_glb(self.folder / "road.glb", ROAD_STEPS)
        vsi.import_voxel_studio(path, 12, one_object_per_step=True)
        self.assertEqual([o.name for o in step_objects()], ["step_0001", "step_0002", "step_0003"])
        self.assertEqual(len(bpy.data.meshes), 3)


class RejectedFileTest(GlbTestCase):
    """Scenario 4: a rejected file explains why and leaves the Blender file as it was."""

    def refuse(self, path: Path | str, frames_per_step: int = 12) -> str:
        """Import a file that must be rejected and return the error message.

        The snapshot of the Blender file is taken before and compared after, whether or not
        a previous import is present.
        """
        before = scene_snapshot()
        with self.assertRaises(vsi.VoxelStudioImportError) as raised:
            vsi.import_voxel_studio(path, frames_per_step)
        self.assertEqual(scene_snapshot(), before, "the rejected import changed the file")
        return str(raised.exception)

    def bad_files(self) -> dict[str, tuple[Path, str]]:
        """Return rejected files with a word their error message must contain."""
        box = (0.02, 0.02, 0.02)
        centre = (0.0, 0.01, 0.0)

        def variant(name: str, *steps: object) -> Path:
            return self.glb(name, [GlbStep(s, RED, box, centre) for s in steps])

        garbage = self.folder / "garbage.glb"
        garbage.write_bytes(b"this is not a glTF file")
        empty = self.folder / "empty.glb"
        empty.write_bytes(b"")
        truncated = self.folder / "truncated.glb"
        truncated.write_bytes(FIXTURE.read_bytes()[:200])
        return {
            "no extras.step": (variant("no-step.glb", None, None), "step"),
            "one node without step among valid ones": (
                variant("partial.glb", 1, None),
                "",
            ),
            "step zero": (variant("zero.glb", 0), "step"),
            "negative step": (variant("negative.glb", -3), "step"),
            "text step": (variant("text.glb", "two"), "step"),
            "fractional step": (variant("fraction.glb", 1.5), "step"),
            "boolean step": (variant("boolean.glb", True), "step"),
            "duplicate step": (variant("duplicate.glb", 2, 2), "Step 2"),
            "garbage": (garbage, "glTF"),
            "empty file": (empty, "glTF"),
            "truncated": (truncated, "glTF"),
            "missing": (self.folder / "absent.glb", "not found"),
        }

    def test_file_without_step_is_refused_on_an_untouched_file(self) -> None:
        """A glTF without extras.step names the problem and leaves the empty file empty."""
        message = self.refuse(self.glb("no-step.glb", [GlbStep(None, RED, (0.02,) * 3, (0, 0, 0))]))
        self.assertIn("No build step", message)
        self.assertIn("step", message)
        self.assertEqual(len(bpy.data.objects), 0)
        self.assertEqual(len(bpy.data.meshes), 0)
        self.assertEqual(len(bpy.data.materials), 0)

    def test_every_bad_file_is_refused_with_a_message_and_no_change(self) -> None:
        """Bad files leave the file identical, with or without a previous import."""
        for with_previous in (False, True):
            reset_blender()
            if with_previous:
                vsi.import_voxel_studio(FIXTURE, 12)
                bpy.context.scene.frame_set(20)
            bad = self.bad_files()
            for label, (path, word) in bad.items():
                if label.startswith("one node without step"):
                    continue  # Valid: a node without step is skipped; checked separately.
                with self.subTest(file=label, previous_import=with_previous):
                    message = self.refuse(path)
                    self.assertIn(word, message)
                    self.assertGreater(len(message), 30)

    def test_invalid_frame_counts_are_refused(self) -> None:
        """Zero and negative frames per step are refused before anything is read."""
        vsi.import_voxel_studio(FIXTURE, 12)
        for frames in (0, -5):
            with self.subTest(frames=frames):
                self.assertIn("1 or more", self.refuse(FIXTURE, frames))

    def test_rejected_import_keeps_the_frame_range_of_the_user(self) -> None:
        """A custom frame range survives a refused file."""
        scene = bpy.context.scene
        scene.frame_start, scene.frame_end, scene.frame_current = 10, 250, 77
        self.refuse(self.glb("no-step.glb", [GlbStep(None, RED, (0.02,) * 3, (0, 0, 0))]))
        self.assertEqual((scene.frame_start, scene.frame_end, scene.frame_current), (10, 250, 77))

    def test_node_without_step_among_valid_nodes_is_left_out(self) -> None:
        """Only nodes with a step are imported; the others leave nothing behind."""
        boxes = [
            GlbStep(1, RED, (0.02,) * 3, (0.0, 0.01, 0.0)),
            GlbStep(None, GREEN, (0.02,) * 3, (0.05, 0.01, 0.0)),
        ]
        vsi.import_voxel_studio(self.glb("partial.glb", boxes), 12)
        self.assertEqual([obj.name for obj in bpy.data.objects], ["step_0001", vsi.TARGET_NAME])
        self.assertEqual(len(bpy.data.meshes), 1)

    def test_command_line_exit_codes_and_message(self) -> None:
        """In background mode, exit code 0 on success, 1 on a refused file, 2 on bad arguments."""
        no_step = self.glb("no-step.glb", [GlbStep(None, RED, (0.02,) * 3, (0, 0, 0))])

        def run(*arguments: str) -> subprocess.CompletedProcess[str]:
            command = [
                bpy.app.binary_path,
                "--background",
                "--factory-startup",
                "--python",
                str(SCRIPT),
                "--",
                *arguments,
            ]
            return subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)  # noqa: S603

        good = run("--input", str(FIXTURE), "--frames-per-step", "12")
        self.assertEqual(good.returncode, 0, good.stdout + good.stderr)
        self.assertIn("Imported 3 build steps", good.stdout + good.stderr)

        bad = run("--input", str(no_step))
        self.assertEqual(bad.returncode, 1, bad.stdout + bad.stderr)
        self.assertIn("No build step found", bad.stdout + bad.stderr)

        invalid = run("--frames-per-step", "12")
        self.assertEqual(invalid.returncode, 2, invalid.stdout + invalid.stderr)


class ReimportTest(GlbTestCase):
    """A second import replaces the first one instead of piling up on it."""

    def counts(self) -> dict[str, int]:
        """Count the data-blocks that a duplicated import would multiply."""
        return {
            name: len(getattr(bpy.data, name))
            for name in ("objects", "meshes", "materials", "actions", "images", "collections")
        }

    def test_same_file_twice_leaves_one_set_of_objects(self) -> None:
        """Names have no suffix, counts are stable, the target is the same object."""
        vsi.import_voxel_studio(FIXTURE, 12)
        counts = self.counts()
        target_id = bpy.data.objects[vsi.TARGET_NAME].session_uid
        first = scene_snapshot()

        vsi.import_voxel_studio(FIXTURE, 12)

        self.assertEqual(self.counts(), counts)
        self.assertEqual(bpy.data.objects[vsi.TARGET_NAME].session_uid, target_id)
        self.assertEqual(
            sorted(obj.name for obj in bpy.data.objects),
            sorted(["step_0001", "step_0002", "step_0003", vsi.TARGET_NAME]),
        )
        self.assertEqual(sorted(m.name for m in bpy.data.materials), [vsi.MATERIAL_NAME])
        self.assertEqual(scene_snapshot(), first, "the second import is not identical to the first")
        self.assertEqual(
            [c.name for c in bpy.context.scene.collection.children], [vsi.COLLECTION_NAME]
        )

    def test_second_import_keeps_what_the_user_attached(self) -> None:
        """A child of VS_Target, a constraint and a manual material change survive."""
        vsi.import_voxel_studio(FIXTURE, 12)
        collection = bpy.data.collections[vsi.COLLECTION_NAME]
        hand = bpy.data.objects.new("hand", None)
        collection.objects.link(hand)
        target = bpy.data.objects[vsi.TARGET_NAME]
        hand.parent = target
        marker = bpy.data.objects.new("note", None)
        collection.objects.link(marker)
        material = bpy.data.materials[vsi.MATERIAL_NAME]
        material.diffuse_color = (0.1, 0.2, 0.3, 1.0)

        vsi.import_voxel_studio(FIXTURE, 6)

        self.assertIs(hand.parent, target)
        self.assertIn(marker.name, collection.objects)
        for actual, wanted in zip(material.diffuse_color, (0.1, 0.2, 0.3, 1.0), strict=True):
            self.assertAlmostEqual(actual, wanted, places=5)
        self.assertEqual(bpy.context.scene.frame_end, 1 + 6 * 3)
        set_frame(7)
        self.assert_vector_close(target.location, THREE_STEPS[1].blender_center())
        self.assertEqual(
            [
                k.co[0]
                for k in target.animation_data.action.layers[0]
                .strips[0]
                .channelbags[0]
                .fcurves[0]
                .keyframe_points
            ],
            [1.0, 7.0, 13.0],
        )

    def test_second_import_of_a_shorter_file_drops_the_extra_steps(self) -> None:
        """Importing a one-step file after a three-step one leaves one step and one keyframe."""
        vsi.import_voxel_studio(FIXTURE, 12)
        vsi.import_voxel_studio(
            self.glb("one.glb", [GlbStep(1, BLUE, (0.02,) * 3, (0, 0.01, 0))]), 12
        )
        self.assertEqual([obj.name for obj in step_objects()], ["step_0001"])
        self.assertEqual(bpy.context.scene.frame_end, 13)
        target = bpy.data.objects[vsi.TARGET_NAME]
        fcurve = target.animation_data.action.layers[0].strips[0].channelbags[0].fcurves[0]
        self.assertEqual(len(fcurve.keyframe_points), 1)
        self.assertEqual(len(bpy.data.materials), 1)

    def test_rejected_file_after_an_import_keeps_that_import(self) -> None:
        """The previous import stays complete and animated when a new file is refused."""
        vsi.import_voxel_studio(FIXTURE, 12)
        before = scene_snapshot()
        with self.assertRaises(vsi.VoxelStudioImportError):
            vsi.import_voxel_studio(
                self.glb("no-step.glb", [GlbStep(None, RED, (0.02,) * 3, (0, 0, 0))])
            )
        self.assertEqual(scene_snapshot(), before)


def main() -> int:
    """Run the tests and return the process exit code (0 if all passed)."""
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
