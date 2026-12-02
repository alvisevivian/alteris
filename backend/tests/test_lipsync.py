import os
from pathlib import Path

import pytest

from app.engines.animation.lipsync import analyze


@pytest.mark.asyncio
async def test_real_phonetic_analysis_when_available():
    tool = os.environ.get("ALTERIS_TEST_RHUBARB")
    audio = os.environ.get("ALTERIS_TEST_AUDIO")
    if not tool or not audio:
        pytest.skip("Set ALTERIS_TEST_RHUBARB and ALTERIS_TEST_AUDIO for integration validation.")
    cues = await analyze(Path(tool), Path(audio), "it")
    assert cues and all(cue["start"] < cue["end"] for cue in cues)
    assert any(cue["value"] != "X" for cue in cues)
