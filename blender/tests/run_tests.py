"""Tests of the Voxel Studio import script, run inside Blender on the reference file.

Run from the root of the repository; the exit code is non-zero if a test fails:

    blender --background --python blender/tests/run_tests.py

The reference file ``fixtures/three-steps.glb`` is written by the editor (see
``scripts/generate-glb-fixture.test.mjs``): an 8x8x8 grid with step 1 in red (6x1x6 slab),
step 2 in green (2x2x2 block) and step 3 in blue (one voxel). The other files the tests
need are derived from it in a temporary folder, or written there by
:func:`write_voxel_glb` when a test needs steps made of several separate pieces.
"""

from __future__ import annotations

import json
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from collections import Counter
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import bpy
from bpy_extras import anim_utils

TESTS_FOLDER = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS_FOLDER.parent))

import voxel_studio_import as vsi  # noqa: E402 - needs the folder of the script on sys.path

FIXTURE = TESTS_FOLDER / "fixtures" / "three-steps.glb"
SCRIPT = TESTS_FOLDER.parent / "voxel_studio_import.py"

#: Centers of the three steps in Blender, in meters: the glTF translations of the nodes
#: (0, 0.005, 0), (-0.01, 0.02, -0.01) and (-0.015, 0.035, -0.015) after the axis
#: conversion of the importer, glTF (x, y, z) -> Blender (x, -z, y).
STEP_CENTERS = {
    1: (0.0, 0.0, 0.005),
    2: (-0.01, 0.01, 0.02),
    3: (-0.015, 0.015, 0.035),
}

#: Index of the dominant RGB channel of each step of the reference file.
STEP_DOMINANT_CHANNEL = {1: 0, 2: 1, 3: 2}

#: Tolerance on positions, in meters: glTF stores 32-bit floats.
POSITION_TOLERANCE = 1e-6

#: Header of a binary glTF file: magic, version, total length (little-endian uint32).
GLB_HEADER = struct.Struct("<4sII")

#: Header of a chunk of a binary glTF file: length of the data, type.
GLB_CHUNK_HEADER = struct.Struct("<I4s")

#: Edge of a voxel in the files of the editor, in meters.
VOXEL_SIZE = 0.01

#: glTF codes: 32-bit float and unsigned integer components, vertex and index buffers.
GLTF_FLOAT, GLTF_UNSIGNED_INT = 5126, 5125
GLTF_VERTEX_BUFFER, GLTF_INDEX_BUFFER = 34962, 34963

GRAY = (0.2, 0.2, 0.2)
RED = (0.6, 0.03, 0.03)
GREEN = (0.03, 0.6, 0.03)
BLUE = (0.03, 0.03, 0.6)


@dataclass(frozen=True)
class VoxelBox:
    """A box of voxels of a test file, meshed as the editor does: one rectangle per side.

    Attributes:
        low: Lowest corner of the box, in voxels, in the axes of the editor (y up).
        high: Highest corner of the box, in voxels; above `low` on every axis.
        color: Linear RGB of the box.
        top_only: Write the top side only, as for voxels set flush in an earlier step,
            whose other sides the editor hides.
    """

    low: tuple[int, int, int]
    high: tuple[int, int, int]
    color: tuple[float, float, float] = GRAY
    top_only: bool = False

    def blender_center(self) -> tuple[float, float, float]:
        """Return the center of the box in Blender, in meters: (x, y, z) -> (x, -z, y)."""
        x, y, z = ((self.low[axis] + self.high[axis]) / 2 * VOXEL_SIZE for axis in range(3))
        return (x, -z, y)


def bounds_center(boxes: Sequence[VoxelBox]) -> tuple[float, float, float]:
    """Return the center of the bounding box of several boxes in Blender, in meters."""
    whole = VoxelBox(
        low=tuple(min(box.low[axis] for box in boxes) for axis in range(3)),
        high=tuple(max(box.high[axis] for box in boxes) for axis in range(3)),
    )
    return whole.blender_center()


def write_voxel_glb(destination: Path, steps: Mapping[int, Sequence[VoxelBox]]) -> Path:
    """Write a file laid out as the editor does, from boxes of voxels given step by step.

    As in a file of the editor (``greedy-mesher.ts`` and ``glb-builder.ts``), every
    rectangle has its own four vertices, shared with no other rectangle, with a normal
    and a color; the node of a step sits on the center of the bounding box of the step,
    and the positions are relative to it. Unlike the editor, sides hidden by another box
    are still written, unless `top_only` is set.

    Args:
        destination: Path of the file to write.
        steps: Boxes of each build step, by step number.

    Returns:
        `destination`.
    """
    binary = bytearray()
    views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []
    meshes: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []

    def add_accessor(values: Sequence[Sequence[float]], target: int, **extra: object) -> int:
        is_index = target == GLTF_INDEX_BUFFER
        code = "I" if is_index else "f"
        data = b"".join(struct.pack(f"<{len(value)}{code}", *value) for value in values)
        views.append(
            {"buffer": 0, "byteOffset": len(binary), "byteLength": len(data), "target": target}
        )
        binary.extend(data)
        accessors.append(
            {
                "bufferView": len(views) - 1,
                "componentType": GLTF_UNSIGNED_INT if is_index else GLTF_FLOAT,
                "count": len(values),
                "type": "SCALAR" if is_index else "VEC3",
                **extra,
            }
        )
        return len(accessors) - 1

    for step, boxes in sorted(steps.items()):
        positions: list[tuple[float, ...]] = []
        normals: list[tuple[float, ...]] = []
        colors: list[tuple[float, ...]] = []
        indices: list[tuple[int]] = []
        for box in boxes:
            for axis in range(3):
                u_axis, v_axis = (axis + 1) % 3, (axis + 2) % 3
                u0, u1 = box.low[u_axis], box.high[u_axis]
                v0, v1 = box.low[v_axis], box.high[v_axis]
                for sign in (1, -1):
                    if box.top_only and (axis, sign) != (1, 1):
                        continue
                    # Counter-clockwise seen from outside, as the editor writes them.
                    ring = (
                        [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                        if sign > 0
                        else [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
                    )
                    first = len(positions)
                    for u, v in ring:
                        corner = [0.0, 0.0, 0.0]
                        corner[axis] = box.high[axis] if sign > 0 else box.low[axis]
                        corner[u_axis], corner[v_axis] = u, v
                        normal = [0.0, 0.0, 0.0]
                        normal[axis] = sign
                        positions.append(tuple(corner))
                        normals.append(tuple(normal))
                        colors.append(box.color)
                    indices += [(first + offset,) for offset in (0, 1, 2, 0, 2, 3)]

        low = [min(position[axis] for position in positions) for axis in range(3)]
        high = [max(position[axis] for position in positions) for axis in range(3)]
        center = [(low[axis] + high[axis]) / 2 for axis in range(3)]
        relative = [
            tuple((position[axis] - center[axis]) * VOXEL_SIZE for axis in range(3))
            for position in positions
        ]
        attributes = {
            "POSITION": add_accessor(
                relative,
                GLTF_VERTEX_BUFFER,
                min=[min(position[axis] for position in relative) for axis in range(3)],
                max=[max(position[axis] for position in relative) for axis in range(3)],
            ),
            "NORMAL": add_accessor(normals, GLTF_VERTEX_BUFFER),
            "COLOR_0": add_accessor(colors, GLTF_VERTEX_BUFFER),
        }
        primitive = {
            "attributes": attributes,
            "indices": add_accessor(indices, GLTF_INDEX_BUFFER),
            "material": 0,
        }
        meshes.append({"primitives": [primitive]})
        nodes.append(
            {
                "name": f"step_{step:04d}",
                "translation": [coordinate * VOXEL_SIZE for coordinate in center],
                "mesh": len(meshes) - 1,
                "extras": {"step": step},
            }
        )

    document = {
        "asset": {"version": "2.0", "generator": "Voxel Studio import tests"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes))), "extras": {"formatVersion": 1}}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [
            {
                "name": vsi.MATERIAL_NAME,
                "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 1},
            }
        ],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(binary)}],
    }
    json_bytes = json.dumps(document, separators=(",", ":")).encode()
    json_bytes += b" " * (-len(json_bytes) % 4)
    total = GLB_HEADER.size + 2 * GLB_CHUNK_HEADER.size + len(json_bytes) + len(binary)
    destination.write_bytes(
        GLB_HEADER.pack(b"glTF", 2, total)
        + GLB_CHUNK_HEADER.pack(len(json_bytes), b"JSON")
        + json_bytes
        + GLB_CHUNK_HEADER.pack(len(binary), b"BIN\0")
        + bytes(binary)
    )
    return destination


def write_glb_variant(
    destination: Path,
    edit_node: Callable[[dict[str, Any]], None],
    edit_document: Callable[[dict[str, Any]], None] | None = None,
) -> Path:
    """Write a copy of the reference file whose nodes went through `edit_node`.

    Args:
        destination: Path of the file to write.
        edit_node: Called with each node of the glTF JSON, which it changes in place.
        edit_document: Called once with the whole glTF JSON, after the nodes, to change
            what is not a node (materials, images); nothing more is changed if omitted.

    Returns:
        `destination`.
    """
    data = FIXTURE.read_bytes()
    magic, version, _ = GLB_HEADER.unpack_from(data, 0)
    json_length, json_type = GLB_CHUNK_HEADER.unpack_from(data, GLB_HEADER.size)
    json_start = GLB_HEADER.size + GLB_CHUNK_HEADER.size
    document = json.loads(data[json_start : json_start + json_length])
    for node in document["nodes"]:
        edit_node(node)
    if edit_document is not None:
        edit_document(document)

    json_bytes = json.dumps(document, separators=(",", ":")).encode()
    # Chunks are aligned on 4 bytes; the JSON chunk is padded with spaces.
    json_bytes += b" " * (-len(json_bytes) % 4)
    other_chunks = data[json_start + json_length :]
    total = json_start + len(json_bytes) + len(other_chunks)
    destination.write_bytes(
        GLB_HEADER.pack(magic, version, total)
        + GLB_CHUNK_HEADER.pack(len(json_bytes), json_type)
        + json_bytes
        + other_chunks
    )
    return destination


def write_png(destination: Path) -> Path:
    """Write a valid PNG image of one white pixel.

    Args:
        destination: Path of the file to write.

    Returns:
        `destination`.
    """

    def chunk(kind: bytes, payload: bytes) -> bytes:
        body = kind + payload
        return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body))

    # 1x1 pixel, 8 bits per channel, RGB; one scanline: filter byte 0, then the pixel.
    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    destination.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"\x00\xff\xff\xff"))
        + chunk(b"IEND", b"")
    )
    return destination


def scene_fingerprint() -> dict[str, Any]:
    """Describe the Blender file closely enough to detect any leftover of an import.

    Returns:
        The names of all data-blocks per kind, the objects of each collection, and the
        frame range, selection, active object and custom properties of the scene.
    """
    scene = bpy.context.scene
    fingerprint: dict[str, Any] = {
        prop.identifier: sorted(block.name for block in getattr(bpy.data, prop.identifier))
        for prop in bpy.data.bl_rna.properties
        if prop.type == "COLLECTION"
    }
    fingerprint["collection objects"] = {
        collection.name: sorted(obj.name for obj in collection.objects)
        for collection in [scene.collection, *bpy.data.collections]
    }
    fingerprint["frames"] = (scene.frame_start, scene.frame_end, scene.frame_current)
    fingerprint["selection"] = sorted(obj.name for obj in scene.objects if obj.select_get())
    active = bpy.context.view_layer.objects.active
    fingerprint["active"] = active.name if active else None
    fingerprint["scene properties"] = sorted(scene.keys())
    return fingerprint


def keyframes(obj: bpy.types.Object, data_path: str, index: int = 0) -> list[Any]:
    """Return the keyframe points of one animated channel of an object, in time order.

    Args:
        obj: Animated object.
        data_path: Animated property, such as ``"scale"``.
        index: Component of the property for vectors.

    Returns:
        The keyframe points; empty if the channel is not animated.
    """
    animation = obj.animation_data
    if animation is None or animation.action is None:
        return []
    channelbag = anim_utils.action_get_channelbag_for_slot(animation.action, animation.action_slot)
    fcurve = channelbag.fcurves.find(data_path, index=index)
    return list(fcurve.keyframe_points) if fcurve else []


def step_objects() -> dict[int, bpy.types.Object]:
    """Return the step objects of the import collection, by step number."""
    collection = bpy.data.collections[vsi.COLLECTION_NAME]
    return {obj[vsi.STEP_PROPERTY]: obj for obj in collection.objects if vsi.STEP_PROPERTY in obj}


def piece_objects() -> dict[int, list[bpy.types.Object]]:
    """Return every object of the Blender file that shows a step, by step then by name."""
    found: dict[int, list[bpy.types.Object]] = {}
    for obj in sorted(bpy.data.objects, key=lambda obj: obj.name):
        if vsi.STEP_PROPERTY in obj:
            found.setdefault(obj[vsi.STEP_PROPERTY], []).append(obj)
    return found


def step_corners(step: int) -> Counter[tuple[tuple[float, ...], ...]]:
    """Describe every face corner of a step at full size, whatever its number of objects.

    Args:
        step: Build step whose objects are read; they must have no parent or rotation.

    Returns:
        How many corners have each (position in the scene, normal, color), the positions
        rounded to a micrometer.
    """
    corners: Counter[tuple[tuple[float, ...], ...]] = Counter()
    for obj in piece_objects()[step]:
        mesh = obj.data
        colors = mesh.color_attributes[mesh.color_attributes.render_color_index]
        if colors.domain != "CORNER":
            raise AssertionError(f"{obj.name}: colors are stored per {colors.domain}")
        for loop in mesh.loops:
            position = obj.location + mesh.vertices[loop.vertex_index].co
            normal = mesh.corner_normals[loop.index].vector
            color = colors.data[loop.index].color
            corners[
                tuple(round(value, 6) for value in position),
                tuple(round(value, 4) for value in normal),
                tuple(round(value, 4) for value in color),
            ] += 1
    return corners


def world_bounds(obj: bpy.types.Object) -> tuple[list[float], list[float]]:
    """Return the lowest and highest corners of a mesh object in the scene, as animated."""
    points = [obj.matrix_world @ vertex.co for vertex in obj.data.vertices]
    return (
        [min(point[axis] for point in points) for axis in range(3)],
        [max(point[axis] for point in points) for axis in range(3)],
    )


def set_frame(frame: int) -> None:
    """Move the scene to a frame and evaluate the animation, as the timeline does."""
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()


def layer_collection(name: str) -> bpy.types.LayerCollection:
    """Return the entry of a collection in the view layer: the row the Outliner shows.

    Args:
        name: Name of a collection linked to the scene.

    Returns:
        The layer collection, which carries the active, excluded and hidden states.

    Raises:
        KeyError: If no collection of the view layer has this name.
    """
    pending = [bpy.context.view_layer.layer_collection]
    while pending:
        layer = pending.pop()
        if layer.name == name:
            return layer
        pending.extend(layer.children)
    raise KeyError(name)


class ImportTestCase(unittest.TestCase):
    """Base of the tests: each one starts from the factory scene of Blender."""

    def setUp(self) -> None:
        """Reset Blender to its default scene (cube, light, camera) and open a temp folder."""
        bpy.ops.wm.read_factory_settings()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.temp_folder = Path(folder.name)

    def assert_position(
        self, actual: Sequence[float], expected: tuple[float, float, float]
    ) -> None:
        """Fail unless `actual` is `expected` within the position tolerance."""
        for axis in range(3):
            self.assertAlmostEqual(actual[axis], expected[axis], delta=POSITION_TOLERANCE)


class ReferenceFileImportTest(ImportTestCase):
    """Import of the three-step reference file with 12 frames per step."""

    def setUp(self) -> None:
        """Import the reference file."""
        super().setUp()
        self.summary = vsi.import_voxel_studio(FIXTURE, frames_per_step=12)

    def test_imports_three_objects_with_their_step(self) -> None:
        """Each step is one mesh object of the dedicated collection, named after its step."""
        objects = step_objects()

        self.assertEqual(self.summary.steps, (1, 2, 3))
        self.assertEqual(sorted(objects), [1, 2, 3])
        for step, obj in objects.items():
            self.assertEqual(obj.type, "MESH")
            self.assertEqual(obj.name, f"step_{step:04d}")
            self.assertEqual([c.name for c in obj.users_collection], [vsi.COLLECTION_NAME])
            self.assert_position(obj.location, STEP_CENTERS[step])
        self.assertIn(vsi.COLLECTION_NAME, bpy.context.scene.collection.children)

    def test_shared_material_renders_vertex_colors(self) -> None:
        """One material for all steps, whose base color comes from the color attribute."""
        objects = step_objects()
        materials = {mat for obj in objects.values() for mat in obj.data.materials}

        self.assertEqual([mat.name for mat in materials], [vsi.MATERIAL_NAME])
        material = materials.pop()
        shader = next(
            node
            for node in material.node_tree.nodes
            if node.bl_idname == "ShaderNodeBsdfPrincipled"
        )
        sources = [link.from_node for link in shader.inputs["Base Color"].links]
        self.assertEqual([node.bl_idname for node in sources], ["ShaderNodeVertexColor"])
        self.assertTrue(shader.outputs["BSDF"].links, "the shader must reach the output")
        # The look of the editor: matte, non-metallic, back faces hidden.
        self.assertEqual(shader.inputs["Roughness"].default_value, 1.0)
        self.assertEqual(shader.inputs["Metallic"].default_value, 0.0)
        self.assertTrue(material.use_backface_culling)

        for step, obj in objects.items():
            attributes = obj.data.color_attributes
            self.assertGreater(len(attributes), 0, f"step {step} has no color attribute")
            # An empty layer name on the node means the render color attribute.
            render_attribute = attributes[attributes.render_color_index]
            self.assertIn(sources[0].layer_name, ("", render_attribute.name))
            color = render_attribute.data[0].color
            dominant = max(range(3), key=lambda channel, color=color: color[channel])
            self.assertEqual(dominant, STEP_DOMINANT_CHANNEL[step])

    def test_scale_keyframes_start_at_frames_1_13_25(self) -> None:
        """Step n grows from scale 0 at 1 + 12 x (n - 1) to scale 1 twelve frames later."""
        for step, obj in step_objects().items():
            start = 1 + 12 * (step - 1)
            for axis in range(3):
                points = keyframes(obj, "scale", axis)
                self.assertEqual([tuple(p.co) for p in points], [(start, 0.0), (start + 12, 1.0)])
                self.assertEqual({p.interpolation for p in points}, {"CUBIC"})
                self.assertEqual({p.easing for p in points}, {"EASE_OUT"})

    def test_steps_are_hidden_before_their_start(self) -> None:
        """A step is hidden in viewport and render until its start frame, visible after."""
        for step, obj in step_objects().items():
            start = 1 + 12 * (step - 1)
            for data_path in ("hide_viewport", "hide_render"):
                points = keyframes(obj, data_path)
                self.assertEqual([tuple(p.co) for p in points], [(start - 1, 1.0), (start, 0.0)])
                self.assertEqual({p.interpolation for p in points}, {"CONSTANT"})

        scene = bpy.context.scene
        second = step_objects()[2]
        scene.frame_set(12)
        self.assertTrue(second.hide_render and second.hide_viewport)
        self.assertEqual(tuple(second.scale), (0.0, 0.0, 0.0))
        scene.frame_set(19)
        self.assertFalse(second.hide_render or second.hide_viewport)
        self.assertTrue(0.0 < second.scale.x < 1.0)
        scene.frame_set(25)
        self.assertEqual(tuple(second.scale), (1.0, 1.0, 1.0))

    def test_scene_ends_with_the_last_step(self) -> None:
        """The scene runs from frame 1 to the end of the third step, and sits on frame 1."""
        scene = bpy.context.scene

        self.assertEqual(self.summary.frame_end, 37)
        self.assertEqual((scene.frame_start, scene.frame_end, scene.frame_current), (1, 37, 1))

    def test_target_has_one_location_keyframe_per_step(self) -> None:
        """VS_Target is an empty keyed on the center of each step at the start of the step."""
        target = bpy.data.objects[vsi.TARGET_NAME]

        self.assertEqual(target.type, "EMPTY")
        self.assertEqual([c.name for c in target.users_collection], [vsi.COLLECTION_NAME])
        frames = [[p.co[0] for p in keyframes(target, "location", axis)] for axis in range(3)]
        self.assertEqual(frames, [[1.0, 13.0, 25.0]] * 3)
        for step, center in STEP_CENTERS.items():
            position = [keyframes(target, "location", axis)[step - 1].co[1] for axis in range(3)]
            self.assert_position(position, center)
        self.assertEqual(keyframes(target, "scale"), [])

    def test_importing_again_replaces_the_previous_import(self) -> None:
        """A second import leaves no duplicate and keeps the target and the material."""
        target = bpy.data.objects[vsi.TARGET_NAME]
        material = bpy.data.materials[vsi.MATERIAL_NAME]
        material.roughness = 0.25
        before = scene_fingerprint()

        vsi.import_voxel_studio(FIXTURE, frames_per_step=6)

        after = scene_fingerprint()
        after["frames"] = before["frames"] = None
        self.assertEqual(after, before)
        self.assertEqual(bpy.data.objects[vsi.TARGET_NAME], target)
        self.assertEqual(bpy.data.materials[vsi.MATERIAL_NAME].roughness, 0.25)
        self.assertEqual(step_objects()[1].data.materials[0], material)
        self.assertEqual([p.co[0] for p in keyframes(target, "location")], [1.0, 7.0, 13.0])
        self.assertEqual([p.co[0] for p in keyframes(step_objects()[3], "scale")], [13.0, 19.0])
        self.assertEqual(bpy.context.scene.frame_end, 19)

    def test_one_piece_steps_are_the_same_with_one_object_per_step(self) -> None:
        """A file whose steps are one piece each gives the same scene with the option."""
        names = scene_fingerprint()
        curves = {
            (obj.name, data_path, axis): [tuple(p.co) for p in keyframes(obj, data_path, axis)]
            for obj in step_objects().values()
            for data_path in ("scale", "hide_viewport", "hide_render")
            for axis in range(3)
        }
        corners = {step: step_corners(step) for step in (1, 2, 3)}

        summary = vsi.import_voxel_studio(FIXTURE, frames_per_step=12, one_object_per_step=True)

        self.assertEqual(summary, self.summary)
        self.assertEqual(summary.object_count, 3)
        self.assertEqual(scene_fingerprint(), names)
        for (name, data_path, axis), points in curves.items():
            obj = bpy.data.objects[name]
            self.assertEqual([tuple(p.co) for p in keyframes(obj, data_path, axis)], points)
        self.assertEqual({step: step_corners(step) for step in (1, 2, 3)}, corners)


#: A road in two steps: the bed, 10 voxels wide and 4 long, then one curb along each
#: side of it. The curbs are 8 voxels apart: step 2 is made of two separate pieces.
ROAD_BED = VoxelBox((0, 0, 0), (10, 1, 4), GRAY)
LEFT_CURB = VoxelBox((0, 1, 0), (1, 2, 4), RED)
RIGHT_CURB = VoxelBox((9, 1, 0), (10, 2, 4), GREEN)
ROAD = {1: [ROAD_BED], 2: [LEFT_CURB, RIGHT_CURB]}


class SeparatePiecesTest(ImportTestCase):
    """A step made of two parts that do not touch: the two curbs of the road."""

    def setUp(self) -> None:
        """Write the road file."""
        super().setUp()
        self.road_file = write_voxel_glb(self.temp_folder / "road.glb", ROAD)

    def test_each_piece_is_an_object_on_its_own_center(self) -> None:
        """The curbs are two objects of step 2, each placed on the center of its curb."""
        summary = vsi.import_voxel_studio(self.road_file, frames_per_step=12)

        self.assertEqual(summary.steps, (1, 2))
        self.assertEqual(summary.object_count, 3)
        self.assertEqual(summary.unsplit_steps, ())
        objects = piece_objects()
        self.assertEqual(
            {step: [obj.name for obj in pieces] for step, pieces in objects.items()},
            {1: ["step_0001"], 2: ["step_0002_001", "step_0002_002"]},
        )
        self.assert_position(objects[1][0].location, ROAD_BED.blender_center())
        material = bpy.data.materials[vsi.MATERIAL_NAME]
        for piece, curb in zip(objects[2], (LEFT_CURB, RIGHT_CURB), strict=True):
            self.assert_position(piece.location, curb.blender_center())
            self.assertEqual(piece[vsi.STEP_PROPERTY], 2)
            self.assertEqual(piece.type, "MESH")
            self.assertEqual(piece.data.name, piece.name)
            self.assertEqual([c.name for c in piece.users_collection], [vsi.COLLECTION_NAME])
            # The six sides of one curb, two triangles each, and nothing of the other curb.
            self.assertEqual(len(piece.data.polygons), 12)
            self.assertEqual(len(piece.data.vertices), 24)
            self.assertEqual(list(piece.data.materials), [material])
            self.assertNotIn(vsi._PIECE_LABEL_NAME, piece.data.attributes)
        # The object and the mesh of the whole step are gone.
        self.assertEqual(
            sorted(mesh.name for mesh in bpy.data.meshes if mesh.name.startswith("step_")),
            ["step_0001", "step_0002_001", "step_0002_002"],
        )

    def test_pieces_grow_together_over_the_frames_of_their_step(self) -> None:
        """Both curbs scale from 0 to 1 over frames 13 to 25 and are hidden before."""
        vsi.import_voxel_studio(self.road_file, frames_per_step=12)

        for piece in piece_objects()[2]:
            for axis in range(3):
                points = keyframes(piece, "scale", axis)
                self.assertEqual([tuple(p.co) for p in points], [(13.0, 0.0), (25.0, 1.0)])
                self.assertEqual({p.interpolation for p in points}, {"CUBIC"})
                self.assertEqual({p.easing for p in points}, {"EASE_OUT"})
            for data_path in ("hide_viewport", "hide_render"):
                points = keyframes(piece, data_path)
                self.assertEqual([tuple(p.co) for p in points], [(12.0, 1.0), (13.0, 0.0)])
        self.assertEqual(bpy.context.scene.frame_end, 25)

    def test_no_piece_leaves_its_place_while_it_grows(self) -> None:
        """At every frame, a curb stays in its final box and nothing crosses the road."""
        vsi.import_voxel_studio(self.road_file, frames_per_step=12)
        pieces = piece_objects()[2]
        set_frame(25)
        final_bounds = {piece.name: world_bounds(piece) for piece in pieces}
        left_edge = LEFT_CURB.high[0] * VOXEL_SIZE
        right_edge = RIGHT_CURB.low[0] * VOXEL_SIZE

        for frame in range(13, 26):
            set_frame(frame)
            for piece in pieces:
                low, high = world_bounds(piece)
                final_low, final_high = final_bounds[piece.name]
                for axis in range(3):
                    self.assertGreaterEqual(low[axis], final_low[axis] - POSITION_TOLERANCE)
                    self.assertLessEqual(high[axis], final_high[axis] + POSITION_TOLERANCE)
                # Blender x is the x of the editor: the road lies between the two curbs.
                self.assertFalse(
                    low[0] < right_edge - POSITION_TOLERANCE
                    and high[0] > left_edge + POSITION_TOLERANCE,
                    f"{piece.name} is on the road at frame {frame}: x from {low[0]} to {high[0]}",
                )

    def test_target_stays_on_the_center_of_the_whole_step(self) -> None:
        """VS_Target has one keyframe per step; for step 2, between the two curbs."""
        vsi.import_voxel_studio(self.road_file, frames_per_step=12)
        target = bpy.data.objects[vsi.TARGET_NAME]

        frames = [[p.co[0] for p in keyframes(target, "location", axis)] for axis in range(3)]
        self.assertEqual(frames, [[1.0, 13.0]] * 3)
        centers = (ROAD_BED.blender_center(), bounds_center([LEFT_CURB, RIGHT_CURB]))
        for rank, center in enumerate(centers):
            position = [keyframes(target, "location", axis)[rank].co[1] for axis in range(3)]
            self.assert_position(position, center)

    def test_split_keeps_positions_normals_and_colors(self) -> None:
        """Every face corner of the step is where it was, with its normal and its color."""
        vsi.import_voxel_studio(self.road_file, frames_per_step=12, one_object_per_step=True)
        whole = {step: step_corners(step) for step in (1, 2)}
        self.assertEqual(sum(whole[2].values()), 72)

        vsi.import_voxel_studio(self.road_file, frames_per_step=12)

        self.assertEqual({step: step_corners(step) for step in (1, 2)}, whole)
        # Each curb kept its own color: red on the left, green on the right.
        for piece, channel in zip(piece_objects()[2], (0, 1), strict=True):
            attributes = piece.data.color_attributes
            for corner in attributes[attributes.render_color_index].data:
                dominant = max(range(3), key=lambda index, corner=corner: corner.color[index])
                self.assertEqual(dominant, channel)

    def test_one_object_per_step_keeps_the_step_whole(self) -> None:
        """With the option, step 2 is one object that grows from the middle of the road."""
        summary = vsi.import_voxel_studio(
            self.road_file, frames_per_step=12, one_object_per_step=True
        )

        self.assertEqual(summary.object_count, 2)
        objects = piece_objects()
        self.assertEqual(
            {step: [obj.name for obj in pieces] for step, pieces in objects.items()},
            {1: ["step_0001"], 2: ["step_0002"]},
        )
        curbs = objects[2][0]
        self.assert_position(curbs.location, bounds_center([LEFT_CURB, RIGHT_CURB]))
        points = keyframes(curbs, "scale")
        self.assertEqual([tuple(p.co) for p in points], [(13.0, 0.0), (25.0, 1.0)])
        # Halfway, both curbs are still on their way out from the middle of the road.
        set_frame(19)
        low, high = world_bounds(curbs)
        middle = bounds_center([LEFT_CURB, RIGHT_CURB])[0]
        self.assertAlmostEqual((low[0] + high[0]) / 2, middle, delta=POSITION_TOLERANCE)
        self.assertGreater(low[0], LEFT_CURB.low[0] * VOXEL_SIZE + 10 * POSITION_TOLERANCE)
        self.assertLess(high[0], RIGHT_CURB.high[0] * VOXEL_SIZE - 10 * POSITION_TOLERANCE)

    def test_pieces_are_numbered_by_position(self) -> None:
        """Pieces are numbered by x, then y, then z of their center in Blender."""
        near = VoxelBox((0, 0, 0), (1, 1, 1))
        far = VoxelBox((0, 0, 4), (1, 1, 5))
        high = VoxelBox((0, 3, 4), (1, 4, 5))
        right = VoxelBox((5, 0, 0), (6, 1, 1))
        path = write_voxel_glb(self.temp_folder / "posts.glb", {1: [right, near, high, far]})

        vsi.import_voxel_studio(path, frames_per_step=12)

        # The z of the editor is -y in Blender, so the far post comes before the near one.
        pieces = piece_objects()[1]
        self.assertEqual(
            [piece.name for piece in pieces],
            ["step_0001_001", "step_0001_002", "step_0001_003", "step_0001_004"],
        )
        for piece, box in zip(pieces, (far, high, near, right), strict=True):
            self.assert_position(piece.location, box.blender_center())

    def test_importing_again_gives_the_same_pieces(self) -> None:
        """A second import of the same file leaves the same objects, with the same names."""
        vsi.import_voxel_studio(self.road_file, frames_per_step=12)
        before = scene_fingerprint()
        locations = {obj.name: tuple(obj.location) for obj in bpy.data.objects}

        vsi.import_voxel_studio(self.road_file, frames_per_step=12)

        self.assertEqual(scene_fingerprint(), before)
        self.assertEqual({obj.name: tuple(obj.location) for obj in bpy.data.objects}, locations)
        self.assertEqual(len(bpy.data.actions), 4)

    def test_mesh_with_vertices_outside_faces_is_kept_whole(self) -> None:
        """Points that belong to no face would be lost by a split: the step stays whole."""
        triangles = [(0, 0, 0), (1, 0, 0), (0, 1, 0), (5, 0, 0), (6, 0, 0), (5, 1, 0)]
        for loose_points, piece_count in (([], 2), ([(9.0, 9.0, 9.0)], 1)):
            with self.subTest(loose_points=loose_points):
                mesh = bpy.data.meshes.new("step_0001")
                mesh.from_pydata([*triangles, *loose_points], [], [(0, 1, 2), (3, 4, 5)])
                obj = bpy.data.objects.new("step_0001", mesh)
                obj[vsi.STEP_PROPERTY] = 1
                bpy.context.scene.collection.objects.link(obj)

                pieces = vsi._separate_pieces(obj, 1)

                self.assertEqual(len(pieces), piece_count)
                if loose_points:
                    self.assertEqual(pieces, [obj])
                    self.assertEqual(len(obj.data.vertices), 7)
                bpy.data.batch_remove(pieces)


class PieceContactTest(ImportTestCase):
    """What makes two parts of a step one piece: any contact, even at a single point."""

    def import_step(self, *boxes: VoxelBox) -> list[bpy.types.Object]:
        """Import a file whose only step holds `boxes` and return the objects of the step."""
        path = write_voxel_glb(self.temp_folder / "contact.glb", {1: boxes})
        vsi.import_voxel_studio(path, frames_per_step=12)
        return piece_objects()[1]

    def test_parts_with_a_gap_are_separate_pieces(self) -> None:
        """One empty voxel between two boxes is enough to make two pieces."""
        pieces = self.import_step(VoxelBox((0, 0, 0), (1, 1, 1)), VoxelBox((2, 0, 0), (3, 1, 1)))

        self.assertEqual([piece.name for piece in pieces], ["step_0001_001", "step_0001_002"])

    def test_parts_joined_by_a_face_are_one_piece(self) -> None:
        """Two boxes side by side are one piece."""
        pieces = self.import_step(VoxelBox((0, 0, 0), (1, 1, 1)), VoxelBox((1, 0, 0), (2, 1, 1)))

        self.assertEqual([piece.name for piece in pieces], ["step_0001"])

    def test_parts_joined_along_an_edge_are_one_piece(self) -> None:
        """Two boxes that share one edge and nothing else are one piece."""
        pieces = self.import_step(VoxelBox((0, 0, 0), (1, 1, 1)), VoxelBox((1, 1, 0), (2, 2, 1)))

        self.assertEqual([piece.name for piece in pieces], ["step_0001"])

    def test_parts_joined_at_a_corner_are_one_piece(self) -> None:
        """Two boxes that share one corner point and nothing else are one piece."""
        pieces = self.import_step(VoxelBox((0, 0, 0), (1, 1, 1)), VoxelBox((1, 1, 1), (2, 2, 2)))

        self.assertEqual([piece.name for piece in pieces], ["step_0001"])

    def test_edge_inside_a_longer_edge_is_a_contact(self) -> None:
        """A box set along the middle of the edge of a longer one: no vertex in common."""
        long_box = VoxelBox((0, 0, 0), (4, 1, 1))
        short_box = VoxelBox((1, 1, 1), (3, 2, 2))

        pieces = self.import_step(long_box, short_box)

        self.assertEqual([piece.name for piece in pieces], ["step_0001"])
        positions = {tuple(round(value, 6) for value in v.co) for v in pieces[0].data.vertices}
        self.assertEqual(len(positions), 16, "the two boxes must not share a corner position")

    def test_flush_rectangles_that_share_part_of_a_side_are_one_piece(self) -> None:
        """Two staggered rectangles, as merged by the editor, touch without a common vertex."""
        # An S-shaped marking set flush in a road: only its top shows, in two rectangles.
        first = VoxelBox((0, 0, 0), (2, 1, 1), top_only=True)
        second = VoxelBox((1, 0, 1), (3, 1, 2), top_only=True)

        pieces = self.import_step(first, second)

        self.assertEqual([piece.name for piece in pieces], ["step_0001"])
        positions = {tuple(round(value, 6) for value in v.co) for v in pieces[0].data.vertices}
        self.assertEqual(len(positions), 8, "the two rectangles must not share a corner position")


class PieceLimitTest(ImportTestCase):
    """A step of scattered voxels is split up to ``MAX_PIECES_PER_STEP`` pieces only."""

    def scattered_voxels(self, count: int) -> list[VoxelBox]:
        """Return `count` single voxels that do not touch, on a grid 16 voxels wide."""
        corners = [(2 * (index % 16), 0, 2 * (index // 16)) for index in range(count)]
        return [VoxelBox((x, y, z), (x + 1, y + 1, z + 1)) for x, y, z in corners]

    def test_step_at_the_limit_is_split(self) -> None:
        """Exactly the highest number of pieces: one object per voxel, without a warning."""
        limit = vsi.MAX_PIECES_PER_STEP
        path = write_voxel_glb(self.temp_folder / "limit.glb", {1: self.scattered_voxels(limit)})

        with self.assertNoLogs(vsi.logger, level="WARNING"):
            summary = vsi.import_voxel_studio(path, frames_per_step=12)

        self.assertEqual(summary.object_count, limit)
        self.assertEqual(summary.unsplit_steps, ())
        names = [piece.name for piece in piece_objects()[1]]
        self.assertEqual(names, [f"step_0001_{number:03d}" for number in range(1, limit + 1)])

    def test_step_over_the_limit_stays_one_object_with_a_warning(self) -> None:
        """One piece too many: the step is one object, as with the option, and it is said."""
        limit = vsi.MAX_PIECES_PER_STEP
        voxels = self.scattered_voxels(limit + 1)
        path = write_voxel_glb(
            self.temp_folder / "over.glb", {1: [ROAD_BED], 2: voxels, 3: [LEFT_CURB, RIGHT_CURB]}
        )
        user_meshes = len(bpy.data.meshes)

        with self.assertLogs(vsi.logger, level="WARNING") as logs:
            summary = vsi.import_voxel_studio(path, frames_per_step=12)

        self.assertEqual(summary.unsplit_steps, (2,))
        self.assertEqual(summary.object_count, 4)
        self.assertEqual(len(logs.records), 1)
        message = logs.records[0].getMessage()
        self.assertIn("Build step(s) 2:", message)
        self.assertIn(f"more than {limit} separate pieces", message)
        self.assertIn("kept as one object", message)
        objects = piece_objects()
        self.assertEqual(
            {step: [obj.name for obj in pieces] for step, pieces in objects.items()},
            {1: ["step_0001"], 2: ["step_0002"], 3: ["step_0003_001", "step_0003_002"]},
        )
        whole = objects[2][0]
        self.assert_position(whole.location, bounds_center(voxels))
        self.assertEqual(len(whole.data.polygons), 12 * (limit + 1))
        self.assertEqual(
            [tuple(p.co) for p in keyframes(whole, "scale")], [(13.0, 0.0), (25.0, 1.0)]
        )
        # Nothing is left of the search for pieces.
        self.assertEqual(len(bpy.data.meshes), user_meshes + 4)
        self.assertNotIn(vsi._PIECE_LABEL_NAME, whole.data.attributes)


class ReimportAfterOutlinerChangeTest(ImportTestCase):
    """A second import after the user changed the active or visible collections.

    The glTF importer links what it creates to the active collection, which the user sets
    by clicking a row of the Outliner. The second file holds steps 1, 4 and 9, so that
    anything left of the first import (steps 1, 2 and 3) shows.
    """

    def setUp(self) -> None:
        """Import the reference file, then prepare a second file with other step numbers."""
        super().setUp()
        self.user_objects = sorted(obj.name for obj in bpy.data.objects)
        self.user_meshes = sorted(mesh.name for mesh in bpy.data.meshes)
        vsi.import_voxel_studio(FIXTURE, frames_per_step=12)
        self.target = bpy.data.objects[vsi.TARGET_NAME]
        renumbering = {1: 1, 2: 4, 3: 9}

        def renumber(node: dict[str, Any]) -> None:
            node["extras"]["step"] = renumbering[node["extras"]["step"]]

        self.second_file = write_glb_variant(self.temp_folder / "second.glb", renumber)

    def import_second_file_and_check(self) -> None:
        """Import the second file and fail unless it replaced the first import entirely."""
        summary = vsi.import_voxel_studio(self.second_file, frames_per_step=6)

        self.assertEqual(summary.steps, (1, 4, 9))
        objects = step_objects()
        step_names = ["step_0001", "step_0004", "step_0009"]
        self.assertEqual(sorted(objects), [1, 4, 9])
        self.assertEqual([objects[step].name for step in (1, 4, 9)], step_names)
        for obj in objects.values():
            self.assertEqual([c.name for c in obj.users_collection], [vsi.COLLECTION_NAME])

        # Nothing of the first import is left: no object, mesh or action in excess.
        self.assertEqual(
            sorted(obj.name for obj in bpy.data.objects),
            sorted([*self.user_objects, *step_names, vsi.TARGET_NAME]),
        )
        self.assertEqual(
            sorted(mesh.name for mesh in bpy.data.meshes),
            sorted([*self.user_meshes, *step_names]),
        )
        self.assertEqual(len(bpy.data.actions), len(step_names) + 1)

        for rank, step in enumerate((1, 4, 9), start=1):
            start = 1 + 6 * (rank - 1)
            points = keyframes(objects[step], "scale")
            self.assertEqual([tuple(p.co) for p in points], [(start, 0.0), (start + 6, 1.0)])

        self.assertEqual(bpy.data.objects[vsi.TARGET_NAME], self.target)
        self.assertEqual([c.name for c in self.target.users_collection], [vsi.COLLECTION_NAME])
        frames = [p.co[0] for p in keyframes(self.target, "location")]
        self.assertEqual(frames, [1.0, 7.0, 13.0])
        for rank, center in STEP_CENTERS.items():
            position = [
                keyframes(self.target, "location", axis)[rank - 1].co[1] for axis in range(3)
            ]
            self.assert_position(position, center)
        self.assertEqual(bpy.context.scene.frame_end, 19)

    def test_import_collection_is_active(self) -> None:
        """The new steps survive when the importer drops them in the import collection."""
        bpy.context.view_layer.active_layer_collection = layer_collection(vsi.COLLECTION_NAME)
        self.assertEqual(bpy.context.collection.name, vsi.COLLECTION_NAME)

        self.import_second_file_and_check()

    def test_another_collection_is_active(self) -> None:
        """The new steps leave the collection the user had made active."""
        other = bpy.data.collections.new("Props")
        bpy.context.scene.collection.children.link(other)
        bpy.context.view_layer.active_layer_collection = layer_collection(other.name)

        self.import_second_file_and_check()

        self.assertEqual(list(other.objects), [])

    def test_import_collection_is_excluded_from_the_view_layer(self) -> None:
        """An import collection unchecked in the Outliner is still replaced and animated."""
        layer_collection(vsi.COLLECTION_NAME).exclude = True

        self.import_second_file_and_check()

    def test_import_collection_is_hidden(self) -> None:
        """An import collection hidden in the viewport is still replaced and animated."""
        layer_collection(vsi.COLLECTION_NAME).hide_viewport = True
        bpy.data.collections[vsi.COLLECTION_NAME].hide_viewport = True

        self.import_second_file_and_check()

    def test_import_collection_is_active_and_hidden(self) -> None:
        """Hidden but still active: the new steps survive there too."""
        layer = layer_collection(vsi.COLLECTION_NAME)
        layer.hide_viewport = True
        bpy.context.view_layer.active_layer_collection = layer
        self.assertEqual(bpy.context.collection.name, vsi.COLLECTION_NAME)

        self.import_second_file_and_check()

    def test_previous_steps_were_moved_to_nested_collections(self) -> None:
        """Steps the user filed under the import collection, at any depth, are replaced."""
        collection = bpy.data.collections[vsi.COLLECTION_NAME]
        child = bpy.data.collections.new("Walls")
        collection.children.link(child)
        grandchild = bpy.data.collections.new("Windows")
        child.children.link(grandchild)
        previous = step_objects()
        for step, destination in ((2, child), (3, grandchild)):
            collection.objects.unlink(previous[step])
            destination.objects.link(previous[step])

        self.import_second_file_and_check()

        # The collections of the user stay, emptied of the steps that were replaced.
        self.assertEqual([c.name for c in collection.children], [child.name])
        self.assertEqual([c.name for c in child.children], [grandchild.name])
        self.assertEqual(list(child.objects), [])
        self.assertEqual(list(grandchild.objects), [])

    def test_nested_collection_is_active(self) -> None:
        """The new steps survive when the importer drops them in a nested collection."""
        collection = bpy.data.collections[vsi.COLLECTION_NAME]
        child = bpy.data.collections.new("Walls")
        collection.children.link(child)
        bpy.context.view_layer.active_layer_collection = layer_collection(child.name)
        self.assertEqual(bpy.context.collection.name, child.name)

        self.import_second_file_and_check()

        self.assertEqual(list(child.objects), [])

    def import_road_then_posts_and_check(self, change_outliner: Callable[[], None]) -> None:
        """Import two files whose steps have several pieces, the second over the first.

        The road (steps 1 and 2, two curbs in step 2) replaces the reference file; the
        second file holds three posts in step 1 and two blocks in step 3. Fails unless
        the second import left its five pieces, in the import collection, and nothing of
        the road.

        Args:
            change_outliner: Called between the two imports, to move the pieces of the
                road or to change the active or visible collections.
        """
        road_file = write_voxel_glb(self.temp_folder / "road.glb", ROAD)
        posts = [VoxelBox((4 * index, 0, 0), (4 * index + 1, 3, 1), BLUE) for index in range(3)]
        blocks = [VoxelBox((0, 0, 6), (2, 1, 8)), VoxelBox((6, 0, 6), (8, 1, 8))]
        posts_file = write_voxel_glb(self.temp_folder / "posts.glb", {1: posts, 3: blocks})
        vsi.import_voxel_studio(road_file, frames_per_step=12)
        self.assertEqual(
            sorted(obj.name for pieces in piece_objects().values() for obj in pieces),
            ["step_0001", "step_0002_001", "step_0002_002"],
        )
        change_outliner()

        summary = vsi.import_voxel_studio(posts_file, frames_per_step=6)

        self.assertEqual(summary.steps, (1, 3))
        self.assertEqual(summary.object_count, 5)
        piece_names = [f"step_0001_00{number}" for number in (1, 2, 3)]
        piece_names += ["step_0003_001", "step_0003_002"]
        objects = piece_objects()
        self.assertEqual(sorted(objects), [1, 3])
        self.assertEqual([obj.name for step in (1, 3) for obj in objects[step]], piece_names)
        for piece, box in zip([*objects[1], *objects[3]], [*posts, *blocks], strict=True):
            self.assertEqual([c.name for c in piece.users_collection], [vsi.COLLECTION_NAME])
            self.assert_position(piece.location, box.blender_center())
            start = 1 if piece[vsi.STEP_PROPERTY] == 1 else 7
            points = keyframes(piece, "scale")
            self.assertEqual([tuple(p.co) for p in points], [(start, 0.0), (start + 6, 1.0)])

        # Nothing of the road is left: no object, mesh or action in excess.
        self.assertEqual(
            sorted(obj.name for obj in bpy.data.objects),
            sorted([*self.user_objects, *piece_names, vsi.TARGET_NAME]),
        )
        self.assertEqual(
            sorted(mesh.name for mesh in bpy.data.meshes),
            sorted([*self.user_meshes, *piece_names]),
        )
        self.assertEqual(len(bpy.data.actions), len(piece_names) + 1)

        self.assertEqual(bpy.data.objects[vsi.TARGET_NAME], self.target)
        frames = [p.co[0] for p in keyframes(self.target, "location")]
        self.assertEqual(frames, [1.0, 7.0])
        for rank, center in enumerate((bounds_center(posts), bounds_center(blocks))):
            position = [keyframes(self.target, "location", axis)[rank].co[1] for axis in range(3)]
            self.assert_position(position, center)
        self.assertEqual(bpy.context.scene.frame_end, 13)

    def test_pieces_of_a_previous_import_are_replaced(self) -> None:
        """The pieces of the first file all go, whatever their number per step."""
        self.import_road_then_posts_and_check(lambda: None)

    def test_pieces_survive_when_the_import_collection_is_active(self) -> None:
        """The new pieces are not taken for those of the import they replace."""

        def make_import_collection_active() -> None:
            layer = layer_collection(vsi.COLLECTION_NAME)
            bpy.context.view_layer.active_layer_collection = layer

        self.import_road_then_posts_and_check(make_import_collection_active)

    def test_previous_pieces_were_moved_to_nested_collections(self) -> None:
        """Pieces filed under the import collection, at any depth, are replaced too."""
        collection = bpy.data.collections[vsi.COLLECTION_NAME]
        child = bpy.data.collections.new("Curbs")
        collection.children.link(child)
        grandchild = bpy.data.collections.new("Right")
        child.children.link(grandchild)

        def file_the_curbs() -> None:
            left, right = piece_objects()[2]
            for piece, destination in ((left, child), (right, grandchild)):
                collection.objects.unlink(piece)
                destination.objects.link(piece)
            # The importer now drops the new objects next to the old pieces.
            bpy.context.view_layer.active_layer_collection = layer_collection(grandchild.name)

        self.import_road_then_posts_and_check(file_the_curbs)

        self.assertEqual([c.name for c in collection.children], [child.name])
        self.assertEqual([c.name for c in child.children], [grandchild.name])
        self.assertEqual(list(child.objects), [])
        self.assertEqual(list(grandchild.objects), [])

    def test_pieces_when_the_import_collection_is_excluded(self) -> None:
        """Unchecked in the Outliner, the collection still gets its pieces, in place."""

        def exclude_import_collection() -> None:
            layer_collection(vsi.COLLECTION_NAME).exclude = True

        self.import_road_then_posts_and_check(exclude_import_collection)


class ExternalImageTest(ImportTestCase):
    """A file whose material uses a texture stored in an image file next to the ``.glb``.

    The editor never writes such a file; a ``.glb`` from elsewhere can. The script takes
    the vertex colors only: neither the material nor the image of the file may stay.
    """

    def setUp(self) -> None:
        """Write the image and a variant of the reference file that refers to it."""
        super().setUp()
        write_png(self.temp_folder / "outside.png")

        def add_texture(document: dict[str, Any]) -> None:
            document["images"] = [{"uri": "outside.png"}]
            document["textures"] = [{"source": 0}]
            document["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}

        self.textured_file = write_glb_variant(
            self.temp_folder / "textured.glb", lambda node: None, add_texture
        )
        self.user_images = sorted(image.name for image in bpy.data.images)
        self.user_materials = sorted(material.name for material in bpy.data.materials)

    def assert_only_vertex_colors_were_taken(self) -> None:
        """Fail unless the file left one material, made of the nodes of the script only."""
        self.assertEqual(sorted(image.name for image in bpy.data.images), self.user_images)
        self.assertEqual(
            sorted(material.name for material in bpy.data.materials),
            sorted([*self.user_materials, vsi.MATERIAL_NAME]),
        )
        material = bpy.data.materials[vsi.MATERIAL_NAME]
        self.assertEqual(
            sorted(node.bl_idname for node in material.node_tree.nodes),
            ["ShaderNodeBsdfPrincipled", "ShaderNodeOutputMaterial", "ShaderNodeVertexColor"],
        )
        self.assertEqual(list(bpy.data.node_groups), [])
        for step, obj in step_objects().items():
            self.assertEqual(list(obj.data.materials), [material])
            attributes = obj.data.color_attributes
            color = attributes[attributes.render_color_index].data[0].color
            dominant = max(range(3), key=lambda channel, color=color: color[channel])
            self.assertEqual(dominant, STEP_DOMINANT_CHANNEL[step])

    def test_material_and_image_of_the_file_are_not_kept(self) -> None:
        """A first import creates its own material and leaves no image data-block."""
        summary = vsi.import_voxel_studio(self.textured_file, frames_per_step=12)

        self.assertEqual(summary.steps, (1, 2, 3))
        self.assert_only_vertex_colors_were_taken()

    def test_importing_again_keeps_the_material_of_the_first_import(self) -> None:
        """Over a previous import, the textured file changes neither material nor images."""
        vsi.import_voxel_studio(FIXTURE, frames_per_step=12)
        material = bpy.data.materials[vsi.MATERIAL_NAME]

        vsi.import_voxel_studio(self.textured_file, frames_per_step=12)

        self.assertEqual(bpy.data.materials[vsi.MATERIAL_NAME], material)
        self.assert_only_vertex_colors_were_taken()


class StepNumberingTest(ImportTestCase):
    """Scheduling of files whose step numbers have gaps."""

    def test_gaps_in_step_numbers_are_skipped(self) -> None:
        """Steps 1, 4 and 9 play back to back: the rank sets the start, not the number."""
        renumbering = {1: 1, 2: 4, 3: 9}

        def renumber(node: dict[str, Any]) -> None:
            node["extras"]["step"] = renumbering[node["extras"]["step"]]

        path = write_glb_variant(self.temp_folder / "gaps.glb", renumber)

        summary = vsi.import_voxel_studio(path, frames_per_step=12)

        self.assertEqual(summary.steps, (1, 4, 9))
        starts = {step: keyframes(obj, "scale")[0].co[0] for step, obj in step_objects().items()}
        self.assertEqual(starts, {1: 1.0, 4: 13.0, 9: 25.0})
        self.assertEqual(step_objects()[9].name, "step_0009")
        self.assertEqual(bpy.context.scene.frame_end, 37)

    def test_start_frame_follows_the_rank(self) -> None:
        """The start frame is 1 + frames per step x (rank - 1)."""
        self.assertEqual(vsi.step_start_frame(1, 12), 1)
        self.assertEqual(vsi.step_start_frame(3, 12), 25)
        self.assertEqual(vsi.step_start_frame(4, 5), 16)


class AnimationLengthTest(ImportTestCase):
    """The animation lasts at least one frame per step and fits in a Blender scene.

    The reference file has three steps: with 349 524 frames per step it ends at frame
    1 048 573, one before the last frame of Blender; with one frame more per step it
    would end at 1 048 576, two after.
    """

    LONGEST_STEP = 349_524

    def test_last_frame_is_the_one_of_blender(self) -> None:
        """The limit of the script is the highest value Blender accepts as a scene end."""
        frame_end = bpy.types.Scene.bl_rna.properties["frame_end"]

        self.assertEqual(vsi.LAST_FRAME, frame_end.hard_max)

    def test_one_frame_per_step_is_the_shortest_animation(self) -> None:
        """The lowest duration accepted is one frame: three steps end at frame 4."""
        summary = vsi.import_voxel_studio(FIXTURE, frames_per_step=1)

        self.assertEqual(summary.frame_end, 4)
        starts = {step: keyframes(obj, "scale")[0].co[0] for step, obj in step_objects().items()}
        self.assertEqual(starts, {1: 1.0, 2: 2.0, 3: 3.0})

    def test_longest_animation_that_fits_is_imported(self) -> None:
        """Just under the limit, the scene ends where the last step does, unclamped."""
        summary = vsi.import_voxel_studio(FIXTURE, frames_per_step=self.LONGEST_STEP)

        self.assertEqual(summary.frame_end, 1_048_573)
        self.assertEqual(bpy.context.scene.frame_end, 1_048_573)
        points = keyframes(step_objects()[3], "scale")
        self.assertEqual([tuple(p.co) for p in points], [(699_049, 0.0), (1_048_573, 1.0)])

    def test_animation_past_the_last_frame_is_rejected(self) -> None:
        """One frame too many per step: the error names the limit and what would fit."""
        before = scene_fingerprint()

        with self.assertRaises(vsi.VoxelStudioImportError) as raised:
            vsi.import_voxel_studio(FIXTURE, frames_per_step=self.LONGEST_STEP + 1)

        message = str(raised.exception)
        self.assertIn("would end at frame 1048576", message)
        self.assertIn("last frame of Blender (1048574)", message)
        self.assertIn("3 build steps of 349525 frames each", message)
        self.assertIn(f"Use {self.LONGEST_STEP} frames per step or fewer.", message)
        self.assertEqual(scene_fingerprint(), before)

    def test_animation_past_the_last_frame_keeps_a_previous_import(self) -> None:
        """The import already in the scene is neither removed nor shortened."""
        vsi.import_voxel_studio(FIXTURE, frames_per_step=12)
        before = scene_fingerprint()

        with self.assertRaisesRegex(vsi.VoxelStudioImportError, "after the last frame"):
            vsi.import_voxel_studio(FIXTURE, frames_per_step=2_000_000)

        self.assertEqual(scene_fingerprint(), before)
        self.assertEqual(sorted(step_objects()), [1, 2, 3])
        self.assertEqual([p.co[0] for p in keyframes(step_objects()[3], "scale")], [25.0, 37.0])

    def test_too_many_steps_for_any_duration(self) -> None:
        """More steps than Blender has frames: no number of frames per step is advised."""
        path = Path("huge.glb")

        with self.assertRaises(vsi.VoxelStudioImportError) as raised:
            vsi._animation_frame_end(vsi.LAST_FRAME, 1, path)

        self.assertIn("too many build steps", str(raised.exception))
        self.assertNotIn("frames per step or fewer", str(raised.exception))
        # One step fewer fits exactly, at one frame per step.
        self.assertEqual(vsi._animation_frame_end(vsi.LAST_FRAME - 1, 1, path), vsi.LAST_FRAME)


class RejectedFileTest(ImportTestCase):
    """Files and arguments that must be refused without touching the scene."""

    def assert_rejected(self, path: Path, message: str, frames_per_step: int = 12) -> None:
        """Fail unless the import raises `message` and leaves the Blender file unchanged."""
        before = scene_fingerprint()

        with self.assertRaisesRegex(vsi.VoxelStudioImportError, message):
            vsi.import_voxel_studio(path, frames_per_step=frames_per_step)

        self.assertEqual(scene_fingerprint(), before)

    def test_file_without_step_is_rejected(self) -> None:
        """A glTF file whose nodes have no `extras.step` gives an actionable error."""
        path = write_glb_variant(self.temp_folder / "no-step.glb", lambda node: node.pop("extras"))

        self.assert_rejected(path, "No build step found .* exported by Voxel Studio")

    def test_file_without_step_keeps_a_previous_import(self) -> None:
        """A rejected file does not remove or alter the import already in the scene."""
        vsi.import_voxel_studio(FIXTURE, frames_per_step=12)
        path = write_glb_variant(self.temp_folder / "no-step.glb", lambda node: node.pop("extras"))

        self.assert_rejected(path, "No build step found")
        self.assertEqual(sorted(step_objects()), [1, 2, 3])

    def test_unreadable_file_is_rejected(self) -> None:
        """A file that is not glTF gives an actionable error."""
        path = self.temp_folder / "broken.glb"
        path.write_bytes(b"not a glTF file")

        self.assert_rejected(path, "Cannot read .* as a glTF file")

    def test_missing_file_is_rejected(self) -> None:
        """A path that does not exist is reported as such."""
        self.assert_rejected(self.temp_folder / "missing.glb", "File not found")

    def test_invalid_step_is_rejected(self) -> None:
        """A step that is not a positive integer is refused."""

        def zero_step(node: dict[str, Any]) -> None:
            node["extras"]["step"] = 0

        path = write_glb_variant(self.temp_folder / "zero.glb", zero_step)

        self.assert_rejected(path, "invalid step")

    def test_duplicate_step_is_rejected(self) -> None:
        """Two objects with the same step are refused."""

        def same_step(node: dict[str, Any]) -> None:
            node["extras"]["step"] = 1

        path = write_glb_variant(self.temp_folder / "duplicate.glb", same_step)

        self.assert_rejected(path, "carried by two objects")

    def test_frames_per_step_below_one_is_rejected(self) -> None:
        """A step must last at least one frame: zero and negative durations are refused."""
        for frames_per_step in (0, -12):
            with self.subTest(frames_per_step=frames_per_step):
                self.assert_rejected(
                    FIXTURE,
                    f"Frames per step must be 1 or more, got {frames_per_step}",
                    frames_per_step=frames_per_step,
                )


class OperatorTest(ImportTestCase):
    """The add-on entry points: registration and the File > Import operator."""

    def setUp(self) -> None:
        """Register the add-on."""
        super().setUp()
        vsi.register()
        self.addCleanup(vsi.unregister)

    def test_operator_imports_with_its_options(self) -> None:
        """The operator runs the import with the chosen number of frames per step."""
        result = bpy.ops.import_scene.voxel_studio(filepath=str(FIXTURE), frames_per_step=6)

        self.assertEqual(result, {"FINISHED"})
        self.assertEqual(sorted(step_objects()), [1, 2, 3])
        self.assertEqual(bpy.context.scene.frame_end, 19)

    def test_operator_cancels_on_a_rejected_file(self) -> None:
        """A rejected file is reported as an error and the operator is cancelled."""
        path = write_glb_variant(self.temp_folder / "no-step.glb", lambda node: node.pop("extras"))
        before = scene_fingerprint()

        # Blender turns an error report into an exception when the caller is a script.
        with self.assertRaisesRegex(RuntimeError, "No build step found"):
            bpy.ops.import_scene.voxel_studio(filepath=str(path))

        self.assertEqual(scene_fingerprint(), before)

    def test_operator_never_runs_below_one_frame_per_step(self) -> None:
        """The option is bounded: a value below 1 is raised to 1 before the import runs."""
        result = bpy.ops.import_scene.voxel_studio(filepath=str(FIXTURE), frames_per_step=0)

        self.assertEqual(result, {"FINISHED"})
        self.assertEqual(bpy.context.scene.frame_end, 4)

    def test_operator_cancels_on_an_animation_that_is_too_long(self) -> None:
        """An animation past the last frame of Blender is reported, the scene untouched."""
        before = scene_fingerprint()

        with self.assertRaisesRegex(RuntimeError, "after the last frame of Blender"):
            bpy.ops.import_scene.voxel_studio(filepath=str(FIXTURE), frames_per_step=2_000_000)

        self.assertEqual(scene_fingerprint(), before)

    def test_operator_separates_the_pieces_unless_told_otherwise(self) -> None:
        """One Object per Step is off by default; turned on, each step is one object."""
        path = write_voxel_glb(self.temp_folder / "road.glb", ROAD)
        options = bpy.ops.import_scene.voxel_studio.get_rna_type().properties
        self.assertFalse(options["one_object_per_step"].default)

        result = bpy.ops.import_scene.voxel_studio(filepath=str(path))

        self.assertEqual(result, {"FINISHED"})
        names = [obj.name for obj in piece_objects()[2]]
        self.assertEqual(names, ["step_0002_001", "step_0002_002"])

        result = bpy.ops.import_scene.voxel_studio(filepath=str(path), one_object_per_step=True)

        self.assertEqual(result, {"FINISHED"})
        self.assertEqual([obj.name for obj in piece_objects()[2]], ["step_0002"])


class CommandLineTest(ImportTestCase):
    """The command line, run as a user does: a separate Blender in background mode."""

    def run_script(self, *arguments: str) -> subprocess.CompletedProcess[str]:
        """Run the import script in a new background Blender and return its outcome."""
        command = [
            bpy.app.binary_path,
            "--background",
            "--factory-startup",
            "--python",
            str(SCRIPT),
            "--",
            *arguments,
        ]
        # The command is the running Blender and the script under test, nothing else.
        return subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)  # noqa: S603

    def test_one_object_per_step_is_an_option_off_by_default(self) -> None:
        """Without the option the curbs are two objects; with it, the step is one."""
        path = write_voxel_glb(self.temp_folder / "road.glb", ROAD)

        separate = self.run_script("--input", str(path))
        whole = self.run_script("--input", str(path), "--one-object-per-step")

        self.assertEqual(separate.returncode, 0, separate.stdout + separate.stderr)
        self.assertIn("Imported 2 build steps as 3 objects", separate.stdout + separate.stderr)
        self.assertEqual(whole.returncode, 0, whole.stdout + whole.stderr)
        self.assertIn("Imported 2 build steps as 2 objects", whole.stdout + whole.stderr)

    def test_step_with_too_many_pieces_is_reported(self) -> None:
        """Over the limit, the import succeeds and a warning names the step and the limit."""
        count = vsi.MAX_PIECES_PER_STEP + 1
        voxels = [VoxelBox((2 * index, 0, 0), (2 * index + 1, 1, 1)) for index in range(count)]
        path = write_voxel_glb(self.temp_folder / "over.glb", {4: voxels})

        done = self.run_script("--input", str(path))

        output = done.stdout + done.stderr
        self.assertEqual(done.returncode, 0, output)
        self.assertIn("Imported 1 build steps as 1 objects", output)
        self.assertRegex(
            output, rf"WARNING: Build step\(s\) 4: more than {count - 1} separate pieces"
        )


def main() -> None:
    """Run every test and exit Blender with 1 if any of them fails."""
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
