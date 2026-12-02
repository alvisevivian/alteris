import asyncio
import json
import os
import shutil
import time
from pathlib import Path

from app.engines.animation.editor import ROOT
from app.engines.animation.pixel import terminate


def configuration(data_dir):
    blender = os.environ.get("ALTERIS_BLENDER") or shutil.which("blender")
    template = Path(os.environ.get("ALTERIS_FACE_TEMPLATE", data_dir / "tools" / "face-template.blend"))
    if blender and Path(blender).is_file() and template.is_file() and template.suffix.lower() == ".blend":
        return Path(blender).resolve(), template.resolve()
    return None


def read_fit(folder, active):
    path = folder / "rig-fit.json"
    if not path.is_file():
        return None
    status = json.loads(path.read_text(encoding="utf-8"))
    if status["state"] == "Fitting" and not active:
        status["state"] = "Interrupted"
    return status


async def run_fit(config, folder, scan):
    blender, template = config
    output = folder / "rigged" / "head.fbx"
    manifest = output.with_suffix(".json")
    report = folder / "rig-fit.json"
    log = folder / "rig-fit.log"
    started = time.time()
    state = {"state": "Fitting", "started": started}
    process = None

    def write():
        temporary = report.with_suffix(".tmp")
        temporary.write_text(json.dumps(state), encoding="utf-8")
        temporary.replace(report)

    write()
    manifest.unlink(missing_ok=True)
    try:
        args = [
            str(blender), "--background", "--disable-autoexec", "--python-exit-code", "1",
            "--python", str(ROOT / "scripts" / "fit-unreal-head.py"), "--",
            "--template", str(template), "--scan", str(scan), "--out", str(output),
            "--distance", os.environ.get("ALTERIS_FACE_FIT_DISTANCE", ".035"),
            "--bake-size", os.environ.get("ALTERIS_FACE_BAKE_SIZE", "2048"),
        ]
        alignment = folder / "alignment.json"
        if alignment.is_file():
            args.extend(["--alignment", str(alignment)])
        with log.open("wb") as stream:
            process = await asyncio.create_subprocess_exec(*args, stdout=stream, stderr=stream)
            code = await process.wait()
        if code or not manifest.is_file():
            raise ValueError(f"Blender could not fit the offline rig (exit code {code}). Inspect the log.")
        state.update(state="Rig exported", **json.loads(manifest.read_text(encoding="utf-8")))
    except asyncio.CancelledError:
        await terminate(process)
        state.update(state="Cancelled")
    except (OSError, ValueError) as exc:
        state.update(state="Failed", error=str(exc))
    finally:
        if log.is_file():
            with log.open("rb") as stream:
                stream.seek(max(0, log.stat().st_size - 4000))
                state["log"] = stream.read().decode(errors="replace")
        state["ended"] = time.time()
        write()
