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
