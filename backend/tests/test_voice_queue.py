import asyncio
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.api.voice import synthesize


@pytest.mark.asyncio
async def test_voice_requests_wait_and_cancellation_does_not_release_running_engine(tmp_path):
    started = threading.Event()
    release = threading.Event()
    calls = []

    def run(text, source, transcript, language, output, tuning, direction):
        calls.append(text)
        if text == "first":
            started.set()
            assert release.wait(5)
        Path(output).write_bytes(b"audio")
        return {"text": text}

    state = SimpleNamespace(voice_slots=asyncio.Semaphore(1), tts=SimpleNamespace(synthesize=run))
    request = SimpleNamespace(app=SimpleNamespace(state=state))
    first = asyncio.create_task(synthesize(request, "first", None, "", "en", tmp_path / "first"))
    assert await asyncio.to_thread(started.wait, 2)
    second = asyncio.create_task(synthesize(request, "second", None, "", "en", tmp_path / "second"))
    await asyncio.sleep(.05)
    assert calls == ["first"]
    first.cancel()
    await asyncio.sleep(.05)
    assert calls == ["first"]
    release.set()
    with pytest.raises(asyncio.CancelledError):
        await first
    assert (await second)["text"] == "second"
    assert not (tmp_path / "first").exists()
    assert calls == ["first", "second"]


@pytest.mark.asyncio
async def test_chatterbox_routes_the_approved_reference_and_native_controls(tmp_path):
    from app.engines.tts.tuning import VoiceTuning

    events = []
    reference = tmp_path / "approved.wav"

    def run(text, source, transcript, language, output, tuning, direction):
        events.append((text, source, language, tuning.exaggeration, tuning.guidance))
        return {"audio_seconds": 1}

    qwen = SimpleNamespace(unload=lambda: events.append("unloaded Qwen"))
    state = SimpleNamespace(voice_slots=asyncio.Semaphore(1), tts=qwen,
                            chatterbox=SimpleNamespace(synthesize=run))
    request = SimpleNamespace(app=SimpleNamespace(state=state))
    tuning = VoiceTuning(model="chatterbox", exaggeration=.8, guidance=.4)
    await synthesize(request, "Ciao!", reference, "", "it", tmp_path / "voice.wav", tuning)
    assert events == ["unloaded Qwen", ("Ciao!", reference, "it", .8, .4)]
