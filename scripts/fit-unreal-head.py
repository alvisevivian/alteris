"""Fit an aligned scan to an authorized Blender rig and export an Unreal-ready FBX."""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix
from mathutils.bvhtree import BVHTree


def options():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--template", type=Path, required=True)
    parser.add_argument("--scan", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--alignment", type=Path)
    parser.add_argument("--distance", type=float, required=True)
    parser.add_argument("--bake-size", type=int, default=0, choices=(0, 256, 512, 1024, 2048, 4096))
    result = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if not math.isfinite(result.distance) or result.distance <= 0:
        parser.error("--distance must be positive in template scene units")
    if result.scan.suffix.lower() != ".obj":
        parser.error("--scan must be a textured or untextured OBJ mesh")
    if result.out.suffix.lower() != ".fbx":
        parser.error("--out must end in .fbx")
    return result


def import_reference(source, alignment):
    transform = Matrix.Identity(4)
    if alignment:
        values = json.loads(alignment.read_text(encoding="utf-8"))["matrix"]
        if len(values) != 4 or any(len(row) != 4 for row in values) or not all(
            math.isfinite(n) for row in values for n in row
        ) or values[3] != [0, 0, 0, 1]:
            raise ValueError("The scan alignment must be a finite affine 4×4 matrix.")
        transform = Matrix(values)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.wm.obj_import(filepath=str(source.resolve()))
    surfaces = [obj for obj in bpy.context.selected_objects if obj.type == "MESH"]
    if not surfaces:
        raise ValueError("The OBJ did not contain a reference surface.")
    for obj in surfaces:
        obj.matrix_world = transform @ obj.matrix_world
    bpy.context.view_layer.update()
    return surfaces


def fit_head(head, surfaces, max_distance):
    points = []
    polygons = []
    for surface in surfaces:
        offset = len(points)
        points.extend(surface.matrix_world @ vertex.co for vertex in surface.data.vertices)
        polygons.extend(tuple(offset + index for index in polygon.vertices) for polygon in surface.data.polygons)
    if not polygons:
        raise ValueError("The reference scan has no polygons.")
    tree = BVHTree.FromPolygons(points, polygons)
    inverse = head.matrix_world.inverted()
    group = head.vertex_groups.get("AlterisFaceFit")
    if group is None:
        raise ValueError("Add the AlterisFaceFit vertex group to the template head.")
    keys = list(head.data.shape_keys.key_blocks) if head.data.shape_keys else []
    fits = []
    eligible = 0
    for vertex in head.data.vertices:
        inherited = next((entry.weight for entry in vertex.groups if entry.group == group.index), 0.0)
        if not inherited:
            continue
        eligible += 1
        base = keys[0].data[vertex.index].co if keys else vertex.co
        world = head.matrix_world @ base
        nearest, _, _, distance = tree.find_nearest(world, max_distance)
        if nearest is None:
            continue
        weight = inherited * min(1., (max_distance - distance) / (.2 * max_distance))
        fits.append((vertex.index, (inverse @ nearest - base) * weight))
    if not eligible or len(fits) / eligible < .5:
        raise ValueError("Fewer than half the fit vertices matched the scan. Correct its alignment or distance.")
    for index, delta in fits:
        vertex = head.data.vertices[index]
        vertex.co += delta
        for key in keys:
            key.data[index].co += delta
    head.data.update()
    return len(fits), eligible


def bake_albedo(head, surfaces, output, size, distance):
    if not head.data.uv_layers:
        raise ValueError("The template head needs a UV map for albedo transfer.")
    if not any(material and material.use_nodes for obj in surfaces for material in obj.data.materials):
        raise ValueError("The reference scan has no imported diffuse materials to bake.")
    image = bpy.data.images.new("AlterisScanAlbedo", width=size, height=size)
    material = bpy.data.materials.new("AlterisScanSkin")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = image
    nodes.active = texture
    head.data.materials.clear()
    head.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [*surfaces, head]:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = head
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 8
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_selected_to_active=True,
                        cage_extrusion=distance, max_ray_distance=2 * distance, margin=8)
    image.filepath_raw = str(output)
    image.file_format = "PNG"
    image.save()
    image.pack()
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])


def main():
    args = options()
    bpy.ops.wm.open_mainfile(filepath=str(args.template.resolve()))
    head = bpy.data.objects.get("AlterisHead")
    if head is None or head.type != "MESH" or not head.find_armature():
        raise ValueError("The template must contain a mesh named AlterisHead bound to an armature.")
    original_objects = [obj for obj in bpy.context.scene.objects if obj.type in {"MESH", "ARMATURE"}]
    surfaces = import_reference(args.scan, args.alignment)
    matched, eligible = fit_head(head, surfaces, args.distance)

    output = args.out.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    if args.bake_size:
        bake_albedo(head, surfaces, output.with_suffix(".albedo.png"), args.bake_size, args.distance)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in original_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.export_scene.fbx(filepath=str(output), use_selection=True, bake_anim=False,
                             object_types={"ARMATURE", "MESH"}, add_leaf_bones=False,
                             use_mesh_modifiers=False, path_mode="COPY", embed_textures=bool(args.bake_size))
    if not output.is_file() or not output.stat().st_size:
        raise RuntimeError("Blender did not write the rigged FBX.")
    output.with_suffix(".json").write_text(json.dumps({
        "mesh": str(output), "matched_vertices": matched, "eligible_vertices": eligible,
        "albedo": str(output.with_suffix(".albedo.png")) if args.bake_size else None,
    }), encoding="utf-8")


if __name__ == "__main__":
    main()
