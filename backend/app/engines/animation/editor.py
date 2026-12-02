import asyncio
import json
import os
import sys
import time
from pathlib import Path

from app.engines.animation.pixel import terminate


ROOT = Path(__file__).resolve().parents[4]


def editor_path():
    if sys.platform != "win32":
        return None
    default = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Epic Games" / "UE_5.6"
    engine = Path(os.environ.get("ALTERIS_UNREAL_ENGINE_ROOT", default)) / "Engine"
    editor = engine / "Binaries" / "Win64" / "UnrealEditor-Cmd.exe"
    try:
        version = json.loads((engine / "Build" / "Build.version").read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    return editor if editor.is_file() and (version.get("MajorVersion"), version.get("MinorVersion")) == (5, 6) else None


def read_import(folder, active):
    path = folder / "unreal-import.json"
    if not path.is_file():
        return None
    value = json.loads(path.read_text(encoding="utf-8"))
    if value["state"] == "Importing" and not active:
        return {**value, "state": "Interrupted"}
    return value


async def run_import(editor, folder, rigged=False):
    path = folder / "unreal-import.json"
    result = folder / "unreal-meshes.json"
    log = folder / "unreal-import.log"
    started = time.time()
    state = {"state": "Importing", "started": started}
    process = None

    def write():
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(state), encoding="utf-8")
        temporary.replace(path)

    write()
    result.unlink(missing_ok=True)
    try:
        with log.open("wb") as stream:
            process = await asyncio.create_subprocess_exec(
                str(editor), str(ROOT / "unreal" / "Alteris.uproject"), "-run=pythonscript",
                f"-script={ROOT / 'scripts' / 'import-unreal-scan.py'}", "-unattended", "-nop4", "-stdout",
                env={**os.environ, "ALTERIS_UNREAL_SCAN": str(folder), "ALTERIS_UNREAL_RIGGED": str(int(rigged))},
                stdout=stream, stderr=stream,
            )
            code = await process.wait()
        if code or not result.is_file():
            raise ValueError(f"Unreal Editor did not return imported meshes (exit code {code}).")
        state.update(state="Imported", meshes=json.loads(result.read_text(encoding="utf-8")))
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
