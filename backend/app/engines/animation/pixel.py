import asyncio
import json
import shutil
from pathlib import Path


PLAYER = Path(__file__).resolve().parents[4] / "frontend" / "pixel-signalling.cjs"


async def launch_signalling(folder: Path, token: str, origin: str):
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Pixel Streaming requires Node.js on PATH.")
    ready = folder / "signalling.json"
    with (folder / "signalling.log").open("wb") as log:
        process = await asyncio.create_subprocess_exec(
            node, str(PLAYER), str(ready), token, origin, stdout=log, stderr=log,
        )
    try:
        for _ in range(100):
            if ready.is_file():
                values = json.loads(ready.read_text(encoding="utf-8"))
                return process, tuple(f"ws://127.0.0.1:{values[key]}/{token}"
                                      for key in ("playerPort", "streamerPort"))
            if process.returncode is not None:
                issue = (folder / "signalling.log").read_text(errors="replace")[-600:]
                raise RuntimeError(f"Pixel Streaming signalling failed: {issue}")
            await asyncio.sleep(.05)
        raise RuntimeError("Pixel Streaming signalling did not start in time.")
    except BaseException:
        await terminate(process)
        raise


async def terminate(process):
    if process and process.returncode is None:
        try:
            process.terminate()
            await asyncio.wait_for(process.wait(), 5)
        except TimeoutError:
            process.kill()
            await process.wait()
        except ProcessLookupError:
            pass
