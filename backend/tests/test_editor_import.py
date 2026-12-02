import os
from pathlib import Path

import pytest

from app.engines.animation.editor import read_import, run_import


@pytest.mark.skipif(os.name == "nt", reason="Uses a local POSIX commandlet test double.")
@pytest.mark.asyncio
async def test_import_publishes_actual_commandlet_results(tmp_path):
    fake = tmp_path / "commandlet"
    fake.write_text(
        '#!/bin/sh\nprintf \'["/Game/AlterisScans/Test.Test"]\' > "$ALTERIS_UNREAL_SCAN/unreal-meshes.json"\n',
        encoding="utf-8",
    )
    fake.chmod(0o700)
    job = tmp_path / "job"
    job.mkdir()
    await run_import(fake, job)
    status = read_import(job, False)
    assert status["state"] == "Imported"
    assert status["meshes"] == ["/Game/AlterisScans/Test.Test"]
    assert Path(job / "unreal-import.log").is_file()
