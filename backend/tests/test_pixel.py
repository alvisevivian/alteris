import json
from shutil import which

import pytest

from app.engines.animation.pixel import PLAYER, launch_signalling, terminate


@pytest.mark.asyncio
async def test_loopback_signalling_endpoints(tmp_path):
    if not which("node") or not (PLAYER.parent / "node_modules" / "@epicgames-ps").is_dir():
        pytest.skip("Install the frontend dependencies for Pixel Streaming integration tests.")
    from websockets.asyncio.client import connect
    from websockets.exceptions import InvalidStatus

    origin = "http://127.0.0.1:8010"
    process, (player, streamer) = await launch_signalling(tmp_path, "test-session-token", origin)
    try:
        async with connect(player, origin=origin, open_timeout=2) as browser:
            assert json.loads(await browser.recv())["type"] == "config"
        with pytest.raises(InvalidStatus):
            async with connect(player, origin="http://localhost:9000", open_timeout=2):
                pass
        async with connect(streamer, open_timeout=2) as unreal:
            assert json.loads(await unreal.recv())["type"] == "identify"
    finally:
        await terminate(process)


def test_cinematic_pose_writes_native_morph_weights(tmp_path):
    from types import SimpleNamespace

    from app.api.cinematic import ViewSample
    from app.engines.animation.cinematic import CinematicRuntime

    runtime = CinematicRuntime(tmp_path)
    session = ("profile", "session")
    runtime.session = session
    runtime.folder = tmp_path
    runtime.process = SimpleNamespace(returncode=None)
    pose = ViewSample(jaw=.4, morphs={"mouthFunnel": .7}, hidden=["Hair"], include_image=False)
    assert runtime.frame(session, pose.jaw, pose.include_image, pose.morphs, pose.hidden) is None
    assert json.loads((tmp_path / "pose.json").read_text()) == {
        "jawOpen": .4, "mouthFunnel": .7, "hidden": ["Hair"],
    }
    assert (tmp_path / "jaw.txt").read_text() == "0.4"


def test_cinematic_speech_accepts_one_clip_until_driver_reports_completion(tmp_path):
    from types import SimpleNamespace

    from app.engines.animation.cinematic import CinematicRuntime

    runtime = CinematicRuntime(tmp_path)
    session = ("profile", "session")
    runtime.session = session
    runtime.folder = tmp_path
    runtime.signalling = SimpleNamespace(returncode=None)
    assert not runtime.speech_ready(session)
    (tmp_path / "speech-ready.txt").touch()
    clip = runtime.queue_clip(session, b"synthetic test payload")
    assert (tmp_path / "speech-request.txt").read_text() == clip
    with pytest.raises(RuntimeError, match="already playing"):
        runtime.queue_clip(session, b"second payload")
    (tmp_path / f"{clip}.playing").touch()
    assert runtime.clip_status(session, clip) == "playing"
    runtime.clip_status(session, clip, cancel=True)
    assert (tmp_path / f"{clip}.cancel").exists()
    (tmp_path / f"{clip}.cancelled").touch()
    assert runtime.clip_status(session, clip) == "cancelled"
    second = runtime.queue_clip(session, b"second payload")
    assert (tmp_path / f"{second}.wav").read_bytes() == b"second payload"
    assert not (tmp_path / f"{clip}.wav").exists()


@pytest.mark.asyncio
async def test_stage_switch_uses_only_bound_maps(tmp_path, monkeypatch):
    from app.engines.animation.cinematic import CinematicRuntime

    runtime = CinematicRuntime(tmp_path)
    session = ("profile", "session")
    runtime.session, runtime.folder = session, tmp_path
    monkeypatch.setattr(runtime, "stages", lambda profile: (None, [{"path": "/Game/Maps/Bound", "name": "Bound"}]))
    with pytest.raises(ValueError, match="not bound"):
        await runtime.switch_stage(session, "/Game/Maps/Other")
    assert not (tmp_path / "stage-to-load.txt").exists()
    await runtime.switch_stage(session, "/Game/Maps/Bound")
    assert (tmp_path / "stage-to-load.txt").read_text() == "/Game/Maps/Bound"
