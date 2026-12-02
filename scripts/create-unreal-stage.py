"""Create a stage around an existing skeletal mesh or character Blueprint."""
import json
import os
from pathlib import Path

import unreal


def create_stage(source, level):
    assets = unreal.get_editor_subsystem(unreal.EditorAssetSubsystem)
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)

    asset = assets.load_asset(source)
    if isinstance(asset, unreal.SkeletalMesh):
        actor_type = unreal.SkeletalMeshActor
    elif isinstance(asset, unreal.Blueprint):
        actor_type = assets.load_blueprint_class(source)
    else:
        raise ValueError("Select an imported skeletal mesh or an assembled character Blueprint.")
    if not actor_type:
        raise RuntimeError("The character class could not be loaded.")
    if assets.does_asset_exist(level):
        raise RuntimeError("The level already exists. Open the saved level or choose a new path.")
    if not levels.new_level(level):
        raise RuntimeError("Unreal could not create the stage level.")

    zero = unreal.Vector()
    subject = actors.spawn_actor_from_class(actor_type, zero, unreal.Rotator())
    if not subject:
        raise RuntimeError("Unreal could not spawn the character.")
    if isinstance(asset, unreal.SkeletalMesh):
        subject.skeletal_mesh_component.set_skeletal_mesh_asset(asset)
    subject.tags = list(subject.tags) + ["AlterisSubject"]
    origin, extent = subject.get_actor_bounds(False)
    meshes = subject.get_components_by_class(unreal.SkeletalMeshComponent)
    head = next((mesh.get_socket_location("head") for mesh in meshes if mesh.does_socket_exist("head")), None)
    if head is None:
        head = origin + unreal.Vector(0, 0, extent.z * .72)
    distance = max(25.0, extent.z * 1.15, extent.y * 1.8)
    camera_location = head + unreal.Vector(distance, 0, 0)
    camera_rotation = unreal.MathLibrary.find_look_at_rotation(camera_location, head)
    camera = actors.spawn_actor_from_class(unreal.CameraActor, camera_location, camera_rotation)
    camera.set_editor_property("auto_activate_for_player", unreal.AutoReceiveInput.PLAYER0)
    focus = actors.spawn_actor_from_class(unreal.TargetPoint, head)
    focus.tags = ["AlterisFaceFocus"]
    light_location = head + unreal.Vector(distance, -distance, distance)
    light_rotation = unreal.MathLibrary.find_look_at_rotation(light_location, head)
    light = actors.spawn_actor_from_class(unreal.DirectionalLight, light_location, light_rotation)
    light.tags = ["AlterisKeyLight"]
    light_component = light.get_component_by_class(unreal.DirectionalLightComponent)
    light_component.set_editor_property("mobility", unreal.ComponentMobility.MOVABLE)
    light_component.set_intensity(8.0)
    fill_location = head + unreal.Vector(distance, distance, 0)
    fill = actors.spawn_actor_from_class(unreal.DirectionalLight, fill_location,
                                         unreal.MathLibrary.find_look_at_rotation(fill_location, head))
    fill.get_component_by_class(unreal.DirectionalLightComponent).set_intensity(2.0)
    if not levels.save_current_level():
        raise RuntimeError("Unreal could not save the new character stage.")


def main():
    source = os.environ["ALTERIS_STAGE_SOURCE"]
    level = os.environ["ALTERIS_STAGE_LEVEL"]
    create_stage(source, level)
    if marker := os.environ.get("ALTERIS_STAGE_RESULT"):
        Path(marker).write_text(json.dumps({"level": level, "character": source}), encoding="utf-8")
    unreal.log("Alteris stage created at " + level)


main()
