"""Run inside Unreal Editor's Python commandlet."""
import json
import os
from pathlib import Path

import unreal


def main():
    job = Path(os.environ["ALTERIS_UNREAL_SCAN"])
    rigged = os.environ.get("ALTERIS_UNREAL_RIGGED") == "1"
    output = job / ("rigged" if rigged else "output")
    paths = [str(output / "head.fbx")] if rigged else json.loads((job / "job.json").read_text(encoding="utf-8"))["meshes"]
    automator = unreal.AssetToolsHelpers.get_asset_tools()
    destination = "/Game/AlterisScans/P" + job.parents[1].name.replace("-", "") + "/S" + job.name.replace("-", "")
    tasks = []
    if rigged:
        destination += "/Rig"
    for item in paths:
        source = Path(item).resolve()
        if not source.is_relative_to(output.resolve()) or source.suffix.lower() not in {".obj", ".fbx"}:
            continue
        task = unreal.AssetImportTask()
        task.set_editor_property("filename", str(source))
        task.set_editor_property("destination_path", destination)
        task.set_editor_property("automated", True)
        task.set_editor_property("replace_existing", False)
        task.set_editor_property("save", True)
        if rigged:
            options = unreal.FbxImportUI()
            options.set_editor_property("automated_import_should_detect_type", False)
            options.set_editor_property("import_as_skeletal", True)
            options.set_editor_property("mesh_type_to_import", unreal.FBXImportType.FBXIT_SKELETAL_MESH)
            options.set_editor_property("import_animations", False)
            options.skeletal_mesh_import_data.set_editor_property("import_morph_targets", True)
            task.set_editor_property("factory", unreal.FbxFactory())
            task.set_editor_property("options", options)
        tasks.append(task)
    if not tasks:
        raise RuntimeError("The scan has no supported OBJ or FBX mesh.")
    automator.import_asset_tasks(tasks)
    imported = []
    for task in tasks:
        imported.extend(task.get_editor_property("imported_object_paths"))
    asset_class = unreal.SkeletalMesh if rigged else unreal.StaticMesh
    meshes = [name for name in imported if isinstance(unreal.load_asset(name), asset_class)]
    if not meshes:
        raise RuntimeError("Unreal Editor did not import the expected mesh type. Inspect Unreal's import log.")
    (job / "unreal-meshes.json").write_text(json.dumps(meshes), encoding="utf-8")
    unreal.log("Alteris mesh import complete.")


main()
