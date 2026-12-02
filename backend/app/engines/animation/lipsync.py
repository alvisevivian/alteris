import asyncio
import json
import os
from pathlib import Path


def executable(data_dir: Path) -> Path:
    configured = os.environ.get("ALTERIS_RHUBARB")
    if configured:
        return Path(configured)
    return data_dir / "tools" / "rhubarb" / ("rhubarb.exe" if os.name == "nt" else "rhubarb")


async def analyze(tool: Path, audio: Path, language: str):
    recognizer = "pocketSphinx" if language == "en" else "phonetic"
    process = await asyncio.create_subprocess_exec(
        str(tool), "--machineReadable", "--recognizer", recognizer, "--exportFormat", "json",
        str(audio), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        cwd=tool.parent,
    )
    try:
        stdout, _ = await asyncio.wait_for(process.communicate(), timeout=90)
    except BaseException:
        if process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            await process.wait()
        raise
    if process.returncode:
        raise RuntimeError("The local lip-sync analysis failed.")
    data = json.loads(stdout)
    cues = data.get("mouthCues", [])
    if not isinstance(cues, list):
        raise ValueError("The lip-sync analyzer returned invalid timing data.")
    result = []
    for cue in cues:
        start, end, value = cue["start"], cue["end"], cue["value"]
        if not isinstance(start, (int, float)) or not isinstance(end, (int, float)) or not 0 <= start < end or value not in {"A", "B", "C", "D", "E", "F", "G", "H", "X"}:
            raise ValueError("The lip-sync analyzer returned invalid timing data.")
        result.append({"start": start, "end": end, "value": value})
    return result
