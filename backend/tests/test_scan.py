import os
import threading

import pytest

from app.engines.animation.scan import read_job, run_scan, write_job


@pytest.mark.skipif(os.name == "nt", reason="POSIX subprocess fixture")
@pytest.mark.parametrize("exit_code,stage", [(0, "Completed"), (1, "Failed")])
def test_multiview_batch_publication(tmp_path, exit_code, stage):
    tool = tmp_path / "meshroom-test-double"
    tool.write_text("#!/bin/sh\nwhile [ \"$1\" != '-o' ]; do shift; done\nprintf 'synthetic mesh' > \"$2/mesh.obj\"\nexit " + str(exit_code))
    tool.chmod(0o700)
    job = tmp_path / "job"
    job.mkdir()
    write_job(job, {"started": 1})
    source = tmp_path / "source"
    source.write_bytes(b"synthetic input")
    run_scan(tool, job, [(source, ".jpg")], threading.Event())
    state = read_job(job)
    assert state["stage"] == stage and state["ended"] > 1
    assert (job / "images/00000.jpg").read_bytes() == source.read_bytes()
    if not exit_code:
        assert state["meshes"] == [str(job / "output/mesh.obj")]
