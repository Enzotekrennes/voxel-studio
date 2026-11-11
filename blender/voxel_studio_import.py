"""Import a Voxel Studio ``.glb`` export into Blender and animate its build order.

The file written by the Voxel Studio editor holds one mesh per build step, tagged with
the custom property ``step``. This module imports it with the glTF importer bundled with
Blender, makes each step pop into view one after the other, and animates an empty named
``VS_Target`` that sits on the center of each step when the step starts, so that a hand
model can be attached to it.

It exposes :func:`import_voxel_studio` (the whole import), the operator
``import_scene.voxel_studio`` (File > Import, once installed as an add-on) and a command
line (``blender --python voxel_studio_import.py -- --input scene.glb``). It provides and
animates no hand model, and it does not write the ``.blend`` file.

Written for and tested with Blender 5.1.
"""

from __future__ import annotations

import argparse
import logging
import sys
from dataclasses import dataclass
from pathlib import Path

import bpy
from bpy_extras import anim_utils
from bpy_extras.io_utils import ImportHelper

bl_info = {
    "name": "Voxel Studio Import",
    "author": "Voxel Studio",
    "version": (1, 0, 0),
    "blender": (5, 1, 0),
    "location": "File > Import > Voxel Studio (.glb)",
    "description": "Import a Voxel Studio .glb export and animate its build steps",
    "category": "Import-Export",
}

logger = logging.getLogger(__name__)

#: Collection that receives the step objects and the target; reused by later imports.
COLLECTION_NAME = "Voxel Studio"

#: Name of the empty that travels from step to step; the user attaches a hand to it.
TARGET_NAME = "VS_Target"

#: Name of the material shared by the steps; the same as in the editor (`glb-builder.ts`).
MATERIAL_NAME = "voxel_vertex_colors"

#: Roughness and metallic of the shared material when the script creates it: matte and
#: non-metallic, a neutral base for a painted model, as the editor shows it.
MATERIAL_ROUGHNESS = 1.0
MATERIAL_METALLIC = 0.0

#: Custom property that the glTF importer creates from `extras.step` of a node.
STEP_PROPERTY = "step"

#: Name given to a step object, after its real step number; same as in the `.glb`.
STEP_OBJECT_NAME_FORMAT = "step_{step:04d}"

#: Default duration of a step, in frames: half a second at Blender's default 24 fps.
DEFAULT_FRAMES_PER_STEP = 12

#: Frame at which the first step starts: Blender scenes start at frame 1 by default.
START_FRAME = 1

#: Last frame a Blender scene can hold (``MAXFRAME`` in the source code of Blender); the
#: end of a scene is clamped to it, so a longer animation would be cut without notice.
LAST_FRAME = 1_048_574

#: Display size of the target empty, in meters: 5 voxels of 1 cm, visible next to a
#: tabletop model without hiding it.
TARGET_DISPLAY_SIZE = 0.05

#: Options of the glTF importer. Scene extras and selection are left out so that the
#: importer creates data-blocks only and touches nothing that already exists. Images are
#: not packed: packing reads the image files a `.glb` points to and stores their content
#: in the Blender file, and the script uses no image (see `_discard_imported_materials`).
_GLTF_IMPORT_OPTIONS = {
    "import_scene_extras": False,
    "import_select_created_objects": False,
    "import_pack_images": False,
}


class VoxelStudioImportError(Exception):
    """Raised when a file cannot be imported; the Blender scene is left as it was."""


@dataclass(frozen=True)
class ImportSummary:
    """What an import created.

    Attributes:
        steps: Step numbers found in the file, in build order.
        frame_end: Last frame of the animation, also set as the end of the scene.
    """

    steps: tuple[int, ...]
    frame_end: int


@dataclass(frozen=True)
class _SceneState:
    """What must be restored by hand if an import is abandoned.

    Attributes:
        datablock_uids: `session_uid` of every data-block, per `bpy.data` collection.
        frame_start: First frame of the scene.
        frame_end: Last frame of the scene.
        frame_current: Current frame of the scene.
    """

    datablock_uids: dict[str, frozenset[int]]
    frame_start: int
    frame_end: int
    frame_current: int


def step_start_frame(rank: int, frames_per_step: int) -> int:
    """Return the frame at which a step starts to appear.

    Steps are scheduled by rank, not by number: a file with steps 1, 4 and 9 plays them
    back to back, without waiting for the empty steps in between.

    Args:
        rank: Position of the step among the steps of the file, sorted; 1 for the first.
        frames_per_step: Duration of a step, in frames; at least 1.

    Returns:
        ``START_FRAME + frames_per_step * (rank - 1)``.
    """
    return START_FRAME + frames_per_step * (rank - 1)


def import_voxel_studio(
    filepath: str | Path, frames_per_step: int = DEFAULT_FRAMES_PER_STEP
) -> ImportSummary:
    """Import a Voxel Studio ``.glb`` into the current scene and animate its build order.

    The file is first imported and checked. Only then is the scene changed for good: the
    step objects of a previous import are replaced, the new ones go to the collection
    ``COLLECTION_NAME`` with one shared vertex color material, each step scales from 0 to
    1 from its start frame (see :func:`step_start_frame`) and is hidden before, and
    ``TARGET_NAME`` gets one location keyframe per step.

    Only the geometry, the vertex colors and the ``step`` of the objects are taken from
    the file: its materials and images are deleted, and the shared material is created
    by the script.

    Args:
        filepath: Path of the ``.glb`` file exported by Voxel Studio.
        frames_per_step: Duration of a step, in frames; at least 1, and small enough for
            the last step to end at ``LAST_FRAME`` or before.

    Returns:
        The steps found and the last frame of the animation.

    Raises:
        VoxelStudioImportError: If `frames_per_step` is below 1, the file is missing or
            is not a readable glTF file, no imported object carries a ``step`` property,
            a ``step`` is not a positive integer or is used twice, or the animation
            would end after ``LAST_FRAME``. Nothing is left of the attempt in the Blender
            file.
    """
    path = Path(filepath)
    _check_arguments(path, frames_per_step)

    scene = bpy.context.scene
    state = _capture_scene_state(scene)
    existing_material = bpy.data.materials.get(MATERIAL_NAME)
    try:
        _run_gltf_importer(path)
        imported_objects = _new_datablocks(state, "objects")
        steps = _read_steps(imported_objects, path)
        frame_end = _animation_frame_end(len(steps), frames_per_step, path)
    except VoxelStudioImportError:
        _restore_scene_state(scene, state)
        raise

    step_objects = [obj for _, obj in steps]
    step_names = {obj.name for obj in step_objects}
    bpy.data.batch_remove([obj for obj in imported_objects if obj.name not in step_names])
    _discard_imported_materials(state)

    collection = _ensure_collection(scene)
    _remove_previous_steps(collection, step_objects)
    for step, obj in steps:
        _adopt_step_object(obj, step, collection)

    _share_vertex_color_material(step_objects, existing_material)
    _remove_unused_new_datablocks(state)

    bpy.context.view_layer.update()
    target = _ensure_target(collection)
    for rank, (_, obj) in enumerate(steps, start=1):
        start = step_start_frame(rank, frames_per_step)
        target.location = obj.matrix_world.translation
        target.keyframe_insert("location", frame=start)
        _animate_step(obj, start, frames_per_step)

    scene.frame_start = START_FRAME
    scene.frame_end = frame_end
    # Evaluates the new animation, so that later steps are hidden right away.
    scene.frame_set(START_FRAME)
    return ImportSummary(steps=tuple(step for step, _ in steps), frame_end=frame_end)


def _check_arguments(path: Path, frames_per_step: int) -> None:
    """Reject arguments that cannot produce an animation, before Blender is touched.

    Args:
        path: Path of the file to import.
        frames_per_step: Duration of a step, in frames.

    Raises:
        VoxelStudioImportError: If `frames_per_step` is below 1, the file does not exist
            or the glTF importer of Blender is disabled.
    """
    if frames_per_step < 1:
        raise VoxelStudioImportError(f"Frames per step must be 1 or more, got {frames_per_step}.")
    if not path.is_file():
        raise VoxelStudioImportError(
            f"File not found: '{path}'. Check the path of the .glb exported by Voxel Studio."
        )
    if not hasattr(bpy.types, "IMPORT_SCENE_OT_gltf"):
        raise VoxelStudioImportError(
            "The glTF importer of Blender is disabled. Enable 'glTF 2.0 format' in "
            "Edit > Preferences > Add-ons, then import again."
        )


def _datablock_collections() -> list[str]:
    """Return the names of the `bpy.data` collections (objects, meshes, materials...)."""
    return [prop.identifier for prop in bpy.data.bl_rna.properties if prop.type == "COLLECTION"]


def _capture_scene_state(scene: bpy.types.Scene) -> _SceneState:
    """Record what exists before the import, to tell new data-blocks from old ones.

    Args:
        scene: Scene that receives the import.

    Returns:
        The identifiers of every data-block of the file and the frame range of `scene`.
    """
    return _SceneState(
        datablock_uids={
            name: frozenset(block.session_uid for block in getattr(bpy.data, name))
            for name in _datablock_collections()
        },
        frame_start=scene.frame_start,
        frame_end=scene.frame_end,
        frame_current=scene.frame_current,
    )


def _new_datablocks(state: _SceneState, collection_name: str) -> list[bpy.types.ID]:
    """List the data-blocks of one `bpy.data` collection created since `state`.

    Args:
        state: State captured before the import.
        collection_name: Name of a `bpy.data` collection, such as ``"objects"``.

    Returns:
        The data-blocks that did not exist when `state` was captured.
    """
    known = state.datablock_uids[collection_name]
    return [block for block in getattr(bpy.data, collection_name) if block.session_uid not in known]


def _restore_scene_state(scene: bpy.types.Scene, state: _SceneState) -> None:
    """Undo an abandoned import: delete what it created and restore the frame range.

    Args:
        scene: Scene that received the import.
        state: State captured before the import.

    Side effects:
        Removes every data-block created since `state` from the Blender file.
    """
    created = [block for name in _datablock_collections() for block in _new_datablocks(state, name)]
    if created:
        bpy.data.batch_remove(created)
    # The glTF importer changes the frame range when the file holds animations.
    scene.frame_start = state.frame_start
    scene.frame_end = state.frame_end
    scene.frame_current = state.frame_current


def _run_gltf_importer(path: Path) -> None:
    """Import the file with the glTF importer bundled with Blender.

    Args:
        path: Path of an existing ``.glb`` file.

    Raises:
        VoxelStudioImportError: If the importer rejects the file.

    Side effects:
        Creates objects, meshes and materials in the Blender file, linked to the active
        collection.
    """
    try:
        result = bpy.ops.import_scene.gltf(filepath=str(path), **_GLTF_IMPORT_OPTIONS)
    except RuntimeError as error:
        reason = str(error).strip().removeprefix("Error: ")
        raise VoxelStudioImportError(
            f"Cannot read '{path}' as a glTF file ({reason}). "
            "Export the scene again from Voxel Studio as .glb."
        ) from error
    if "FINISHED" not in result:
        raise VoxelStudioImportError(
            f"Blender did not import '{path}'. Export the scene again from Voxel Studio as .glb."
        )


def _read_steps(objects: list[bpy.types.Object], path: Path) -> list[tuple[int, bpy.types.Object]]:
    """Read the build step of the imported objects and sort them in build order.

    Objects without a ``step`` property are not part of the build order and are left out.

    Args:
        objects: Objects created by the glTF importer.
        path: Path of the imported file, for error messages.

    Returns:
        ``(step, object)`` pairs sorted by step number.

    Raises:
        VoxelStudioImportError: If no object has a ``step`` property, or if a ``step`` is
            not a positive integer or is carried by two objects.
    """
    steps: dict[int, bpy.types.Object] = {}
    for obj in objects:
        if STEP_PROPERTY not in obj:
            continue
        step = obj[STEP_PROPERTY]
        if isinstance(step, bool) or not isinstance(step, int) or step < 1:
            raise VoxelStudioImportError(
                f"Object '{obj.name}' of '{path}' has an invalid step ({step!r}); a positive "
                "integer is expected. Export the scene again from Voxel Studio as .glb."
            )
        if step in steps:
            raise VoxelStudioImportError(
                f"Step {step} of '{path}' is carried by two objects ('{steps[step].name}' and "
                f"'{obj.name}'). Export the scene again from Voxel Studio as .glb."
            )
        steps[step] = obj
    if not steps:
        raise VoxelStudioImportError(
            f"No build step found in '{path}': no object has a 'step' custom property. "
            "Use a .glb exported by Voxel Studio (File > Export .glb), not another glTF file."
        )
    return sorted(steps.items())


def _animation_frame_end(step_count: int, frames_per_step: int, path: Path) -> int:
    """Return the last frame of the animation, refusing one that Blender cannot hold.

    Args:
        step_count: Number of build steps of the file; at least 1.
        frames_per_step: Duration of a step, in frames; at least 1.
        path: Path of the imported file, for the error message.

    Returns:
        The frame at which the last step reaches its full size.

    Raises:
        VoxelStudioImportError: If that frame is after ``LAST_FRAME``. The message gives
            the highest number of frames per step the file allows.
    """
    frame_end = step_start_frame(step_count, frames_per_step) + frames_per_step
    if frame_end <= LAST_FRAME:
        return frame_end
    longest_step = (LAST_FRAME - START_FRAME) // step_count
    advice = (
        f"Use {longest_step} frames per step or fewer."
        if longest_step >= 1
        else "The file has too many build steps to be animated in Blender."
    )
    raise VoxelStudioImportError(
        f"The animation of '{path}' would end at frame {frame_end}, after the last frame of "
        f"Blender ({LAST_FRAME}): {step_count} build steps of {frames_per_step} frames each. "
        f"{advice}"
    )


def _discard_imported_materials(state: _SceneState) -> None:
    """Delete every material and image the glTF importer created.

    The script takes the vertex colors of the file and nothing else of its look. A
    material of the file is never kept, because it can carry textures whose images are
    files outside the ``.glb``, chosen by whoever wrote it: keeping the material would
    keep a reference to those files in the Blender file.

    Args:
        state: State captured before the import.

    Side effects:
        Removes the materials and images created since `state` from the Blender file;
        the material slots of the imported meshes are left empty.
    """
    imported = [*_new_datablocks(state, "materials"), *_new_datablocks(state, "images")]
    if imported:
        bpy.data.batch_remove(imported)


def _ensure_collection(scene: bpy.types.Scene) -> bpy.types.Collection:
    """Return the collection of the import, created and linked to the scene if needed.

    Args:
        scene: Scene that receives the import.

    Returns:
        The collection named ``COLLECTION_NAME``.
    """
    collection = bpy.data.collections.get(COLLECTION_NAME)
    if collection is None:
        collection = bpy.data.collections.new(COLLECTION_NAME)
    if collection not in scene.collection.children_recursive:
        scene.collection.children.link(collection)
    return collection


def _remove_previous_steps(
    collection: bpy.types.Collection, imported: list[bpy.types.Object]
) -> None:
    """Delete the step objects of a previous import, with their meshes and actions.

    Only the objects of `collection` that carry a ``step`` property are deleted, those
    the user moved to a collection nested in `collection` included; the target, the
    nested collections and anything the user added are kept. So are the objects of the
    import in progress: the glTF importer links them to the active collection, which is
    `collection` or one of its children when the user made it active in the Outliner.

    Args:
        collection: Collection of the import.
        imported: Step objects of the import in progress, never deleted.

    Side effects:
        Removes objects, and the meshes and actions that only they used, from the file.
    """
    imported_uids = {obj.session_uid for obj in imported}
    previous = [
        obj
        for obj in collection.all_objects
        if STEP_PROPERTY in obj and obj.session_uid not in imported_uids
    ]
    if not previous:
        return
    owned: list[bpy.types.ID] = [obj.data for obj in previous if obj.data is not None]
    owned += [
        obj.animation_data.action
        for obj in previous
        if obj.animation_data is not None and obj.animation_data.action is not None
    ]
    bpy.data.batch_remove(previous)
    unused = [block for block in owned if block.users == 0]
    if unused:
        bpy.data.batch_remove(unused)


def _adopt_step_object(obj: bpy.types.Object, step: int, collection: bpy.types.Collection) -> None:
    """Move an imported step object to the collection of the import and name it.

    The name is set again because Blender adds a ``.001`` suffix when the object of a
    previous import still existed during the import.

    Args:
        obj: Step object created by the glTF importer.
        step: Build step of the object.
        collection: Collection of the import.
    """
    for other in list(obj.users_collection):
        other.objects.unlink(obj)
    collection.objects.link(obj)
    obj.name = STEP_OBJECT_NAME_FORMAT.format(step=step)
    if obj.data is not None:
        obj.data.name = obj.name


def _share_vertex_color_material(
    step_objects: list[bpy.types.Object], existing: bpy.types.Material | None
) -> None:
    """Give every step object one shared material that renders the vertex colors.

    A material named ``MATERIAL_NAME`` that existed before the import is reused, so that
    its settings survive a new import; otherwise the script creates one (see
    :func:`_create_vertex_color_material`). The materials of the file are never used.

    Args:
        step_objects: Step objects of the import.
        existing: Material named ``MATERIAL_NAME`` found before the import, if any.

    Side effects:
        Replaces the material slots of the step meshes; may create the material or add
        nodes to an existing one.
    """
    meshes = [obj.data for obj in step_objects if isinstance(obj.data, bpy.types.Mesh)]
    material = existing if existing is not None else _create_vertex_color_material()
    _ensure_color_attribute_node(material)
    for mesh in meshes:
        if list(mesh.materials) != [material]:
            mesh.materials.clear()
            mesh.materials.append(material)


def _create_vertex_color_material() -> bpy.types.Material:
    """Create the material of the steps with the look the editor gives a model.

    The material is matte and non-metallic (``MATERIAL_ROUGHNESS``, ``MATERIAL_METALLIC``)
    and hides back faces, like the single-sided material the editor writes to the file.
    Its base color is plugged in by :func:`_ensure_color_attribute_node`.

    Returns:
        A new material named ``MATERIAL_NAME``; the name must be free, which
        :func:`_discard_imported_materials` guarantees when no such material existed
        before the import.

    Side effects:
        Adds a material to the Blender file.
    """
    material = bpy.data.materials.new(MATERIAL_NAME)
    material.use_backface_culling = True
    shader = _ensure_principled_shader(material)
    shader.inputs["Roughness"].default_value = MATERIAL_ROUGHNESS
    shader.inputs["Metallic"].default_value = MATERIAL_METALLIC
    return material


def _ensure_principled_shader(material: bpy.types.Material) -> bpy.types.ShaderNode:
    """Return the Principled BSDF node of a material, created and wired if it is missing.

    Args:
        material: Material shared by the step objects.

    Returns:
        The first Principled BSDF node of the node tree of `material`.

    Side effects:
        Adds a Principled BSDF and, if there is none, a material output when the material
        has no Principled BSDF, and links the two.
    """
    if material.node_tree is None:
        # Blender 5 creates the node tree with the material; this covers older files.
        material.use_nodes = True
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
    if shader is None:
        shader = tree.nodes.new("ShaderNodeBsdfPrincipled")
        output = next(
            (n for n in tree.nodes if n.bl_idname == "ShaderNodeOutputMaterial"), None
        ) or tree.nodes.new("ShaderNodeOutputMaterial")
        tree.links.new(shader.outputs["BSDF"], output.inputs["Surface"])
    return shader


def _ensure_color_attribute_node(material: bpy.types.Material) -> None:
    """Make sure a color attribute node drives the base color of the material.

    The node is left with an empty attribute name, which means the render color attribute
    of each mesh: the one the glTF importer fills from ``COLOR_0``.

    Args:
        material: Material shared by the step objects.

    Side effects:
        Adds a Principled BSDF, a material output or a color attribute node when missing,
        and replaces whatever was plugged into the base color by the color attribute.
    """
    shader = _ensure_principled_shader(material)
    tree = material.node_tree
    base_color = shader.inputs["Base Color"]
    if any(link.from_node.bl_idname == "ShaderNodeVertexColor" for link in base_color.links):
        return
    color_node = tree.nodes.new("ShaderNodeVertexColor")
    color_node.location = (shader.location.x - 250, shader.location.y)
    tree.links.new(color_node.outputs["Color"], base_color)


def _remove_unused_new_datablocks(state: _SceneState) -> None:
    """Delete the imported data-blocks that nothing uses anymore.

    This removes the meshes of the objects left out and what only the deleted materials
    used, such as node groups. Data-blocks that existed before the import are never
    touched.

    Args:
        state: State captured before the import.

    Side effects:
        Removes unused data-blocks created since `state` from the Blender file.
    """
    while True:
        unused = [
            block
            for name in _datablock_collections()
            for block in _new_datablocks(state, name)
            if block.users == 0
        ]
        if not unused:
            return
        # Removing a mesh can free its material in turn, hence the loop.
        bpy.data.batch_remove(unused)


def _ensure_target(collection: bpy.types.Collection) -> bpy.types.Object:
    """Return the target empty, without animation, in the collection of the import.

    An existing target is reused rather than replaced, so that the constraints and
    children the user attached to it survive a new import.

    Args:
        collection: Collection of the import.

    Returns:
        The empty named ``TARGET_NAME``.

    Side effects:
        Removes the previous animation of the target.
    """
    target = bpy.data.objects.get(TARGET_NAME)
    if target is None:
        target = bpy.data.objects.new(TARGET_NAME, None)
        target.empty_display_type = "PLAIN_AXES"
        target.empty_display_size = TARGET_DISPLAY_SIZE
    if target.name not in collection.objects:
        collection.objects.link(target)
    previous_action = target.animation_data.action if target.animation_data else None
    target.animation_data_clear()
    if previous_action is not None and previous_action.users == 0:
        bpy.data.actions.remove(previous_action)
    return target


def _animate_step(obj: bpy.types.Object, start: int, frames_per_step: int) -> None:
    """Make a step object appear: hidden before `start`, then growing from 0 to full size.

    The growth eases out (fast at first, then settling) and never overshoots, so that a
    step does not poke through its neighbors. The object is also hidden in the viewport
    and in renders before `start`: a mesh at scale 0 would otherwise still be selectable
    and cost render time.

    Args:
        obj: Step object, at scale 1.
        start: Frame at which the step starts to appear.
        frames_per_step: Duration of the growth, in frames; at least 1.

    Side effects:
        Creates an action on `obj` with scale and visibility keyframes.
    """
    obj.scale = (0.0, 0.0, 0.0)
    obj.keyframe_insert("scale", frame=start)
    obj.scale = (1.0, 1.0, 1.0)
    obj.keyframe_insert("scale", frame=start + frames_per_step)
    for visibility in ("hide_viewport", "hide_render"):
        setattr(obj, visibility, True)
        obj.keyframe_insert(visibility, frame=start - 1)
        setattr(obj, visibility, False)
        obj.keyframe_insert(visibility, frame=start)

    animation = obj.animation_data
    channelbag = anim_utils.action_get_channelbag_for_slot(animation.action, animation.action_slot)
    for fcurve in channelbag.fcurves:
        if fcurve.data_path != "scale":
            continue
        # Set explicitly: the default of new keyframes is a user preference.
        for keyframe in fcurve.keyframe_points:
            keyframe.interpolation = "CUBIC"
            keyframe.easing = "EASE_OUT"
        fcurve.update()


class IMPORT_SCENE_OT_voxel_studio(bpy.types.Operator, ImportHelper):  # noqa: N801
    """Import a Voxel Studio .glb export and animate its build steps."""

    # Blender imposes the CATEGORY_OT_name form for operator classes, hence the noqa.
    bl_idname = "import_scene.voxel_studio"
    bl_label = "Import Voxel Studio (.glb)"
    bl_options = {"REGISTER", "UNDO"}  # noqa: RUF012 - set literal required by Blender

    filename_ext = ".glb"

    filter_glob: bpy.props.StringProperty(default="*.glb", options={"HIDDEN"})
    frames_per_step: bpy.props.IntProperty(
        name="Frames per Step",
        description="Number of frames each build step takes to appear",
        default=DEFAULT_FRAMES_PER_STEP,
        min=1,
    )

    def execute(self, context: bpy.types.Context) -> set[str]:
        """Run the import on the chosen file and report the outcome to the user.

        Args:
            context: Blender context of the operator; the import uses its scene.

        Returns:
            ``{"FINISHED"}``, or ``{"CANCELLED"}`` with an error report when the file is
            rejected, in which case the scene is unchanged.
        """
        del context  # The import reads bpy.context, which is this context.
        try:
            summary = import_voxel_studio(self.filepath, self.frames_per_step)
        except VoxelStudioImportError as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        self.report(
            {"INFO"},
            f"Imported {len(summary.steps)} build steps, frames {START_FRAME} to "
            f"{summary.frame_end}",
        )
        return {"FINISHED"}


def _draw_import_menu(menu: bpy.types.Menu, context: bpy.types.Context) -> None:
    """Add the operator to the File > Import menu; called by Blender when it is drawn."""
    del context
    menu.layout.operator(IMPORT_SCENE_OT_voxel_studio.bl_idname, text="Voxel Studio (.glb)")


def register() -> None:
    """Register the operator and its File > Import entry; called when the add-on is enabled."""
    bpy.utils.register_class(IMPORT_SCENE_OT_voxel_studio)
    bpy.types.TOPBAR_MT_file_import.append(_draw_import_menu)


def unregister() -> None:
    """Remove the operator and its menu entry; called when the add-on is disabled."""
    bpy.types.TOPBAR_MT_file_import.remove(_draw_import_menu)
    bpy.utils.unregister_class(IMPORT_SCENE_OT_voxel_studio)


def _parse_command_line(arguments: list[str]) -> argparse.Namespace:
    """Parse the arguments given after ``--`` on the Blender command line.

    Args:
        arguments: Arguments that follow ``--``.

    Returns:
        A namespace with `input` (path of the ``.glb``) and `frames_per_step`.

    Raises:
        SystemExit: With code 2 and a usage message if the arguments are invalid.
    """
    parser = argparse.ArgumentParser(
        prog="blender --python voxel_studio_import.py --",
        description="Import a Voxel Studio .glb export and animate its build steps.",
    )
    parser.add_argument(
        "--input", required=True, type=Path, help="path of the .glb exported by Voxel Studio"
    )
    parser.add_argument(
        "--frames-per-step",
        type=int,
        default=DEFAULT_FRAMES_PER_STEP,
        help=f"frames each build step takes to appear (default: {DEFAULT_FRAMES_PER_STEP})",
    )
    return parser.parse_args(arguments)


def _run_command_line(arguments: list[str]) -> int:
    """Import the file named on the command line and log the outcome.

    Args:
        arguments: Arguments that follow ``--`` on the Blender command line.

    Returns:
        0 if the import succeeded, 1 if the file was rejected.
    """
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    options = _parse_command_line(arguments)
    try:
        summary = import_voxel_studio(options.input, options.frames_per_step)
    except VoxelStudioImportError as error:
        logger.error("%s", error)
        return 1
    logger.info(
        "Imported %d build steps from '%s', frames %d to %d",
        len(summary.steps),
        options.input,
        START_FRAME,
        summary.frame_end,
    )
    return 0


def _run_as_script() -> None:
    """Entry point when the file is run by Blender rather than installed as an add-on.

    With arguments after ``--`` (or in background mode), runs the command line; a failure
    exits Blender with a non-zero code in background mode and leaves it open otherwise.
    Without arguments, as from the Scripting tab, opens the file browser of the operator.
    """
    arguments = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if arguments or bpy.app.background:
        exit_code = _run_command_line(arguments)
        if bpy.app.background:
            sys.exit(exit_code)
        return
    # Running the script twice from the Scripting tab must not fail on registration.
    registered = getattr(bpy.types, "IMPORT_SCENE_OT_voxel_studio", None)
    if registered is not None:
        bpy.utils.unregister_class(registered)
    bpy.utils.register_class(IMPORT_SCENE_OT_voxel_studio)
    bpy.ops.import_scene.voxel_studio("INVOKE_DEFAULT")


if __name__ == "__main__":
    _run_as_script()
