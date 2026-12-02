"""Run inside Unreal Editor's Python commandlet."""
import json
import os
from pathlib import Path

import unreal


def main():
    job = Path(os.environ["ALTERIS_UNREAL_SCAN"])
    output = job / "output"
    status = json.loads((job / "job.json").read_text(encoding="utf-8"))
    automator = unreal.AssetToolsHelpers.get_asset_tools()
    destination = "/Game/AlterisScans/P" + job.parents[1].name.replace("-", "") + "/S" + job.name.replace("-", "")
    tasks = []
    for item in status["meshes"]:
        source = Path(item).resolve()
        if not source.is_relative_to(output.resolve()) or source.suffix.lower() not in {".obj", ".fbx"}:
            continue
        task = unreal.AssetImportTask()
        task.set_editor_property("filename", str(source))
        task.set_editor_property("destination_path", destination)
        task.set_editor_property("automated", True)
        task.set_editor_property("replace_existing", False)
        task.set_editor_property("save", True)
        tasks.append(task)
    if not tasks:
        raise RuntimeError("The scan has no supported OBJ or FBX mesh.")
    automator.import_asset_tasks(tasks)
    imported = []
    for task in tasks:
        imported.extend(task.get_editor_property("imported_object_paths"))
    meshes = [name for name in imported if isinstance(unreal.load_asset(name), unreal.StaticMesh)]
    if not meshes:
        raise RuntimeError("Unreal Editor did not import a static mesh. Inspect Unreal's import log.")
    (job / "unreal-meshes.json").write_text(json.dumps(meshes), encoding="utf-8")
    unreal.log("Alteris static mesh import complete.")


main()
