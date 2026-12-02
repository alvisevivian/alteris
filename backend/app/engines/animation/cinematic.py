import asyncio
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path
from uuid import uuid4

from app.engines.animation.pixel import launch_signalling, terminate


class CinematicRuntime:
    """One local packaged UE process, leased by one browser view."""
    def __init__(self, data: Path):
        self.data = data
        self.lock = asyncio.Lock()
        self.process = None
        self.signalling = None
        self.session = None
        self.folder = None
        self.watchdog = None
        self.touched = 0.0
        self.speech_clip = None

    def stages(self, profile):
        manifest = self.data / "unreal-profiles.json"
        if sys.platform != "win32" or not manifest.is_file():
            raise ValueError("Install and bind a packaged Unreal 5.6 character stage on Windows first.")
        config = json.loads(manifest.read_text(encoding="utf-8-sig"))
        exe = Path(config["executable"])
        entry = config["profiles"].get(str(profile), [])
        if not exe.is_absolute() or not exe.is_file() or exe.name.lower() != "alteris.exe":
            raise ValueError("The configured packaged Alteris executable is missing.")
        if isinstance(entry, str):
            entry = [{"path": entry, "name": entry.rsplit("/", 1)[-1]}]
        stages = []
        for candidate in entry:
            path, label = candidate["path"], candidate["name"]
            if re.fullmatch(r"/Game/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_]+", path):
                stages.append({"path": path, "name": str(label)[:100]})
        if not stages:
            raise ValueError("This profile has no prepared Unreal stage.")
        return exe, stages

    def binding(self, profile, selection=None):
        exe, stages = self.stages(profile)
        if selection and not any(stage["path"] == selection for stage in stages):
            raise ValueError("The requested Unreal stage is not bound to this profile.")
        return exe, selection or stages[0]["path"]

    async def start(self, profile, origin=None, selection=None):
        async with self.lock:
            if self.process is not None:
                raise RuntimeError("Another Unreal view is open. Close it before switching.")
            exe, stage = self.binding(profile, selection)
            token = str(uuid4())
            folder = self.data / "unreal-sessions" / token
            folder.mkdir(parents=True)
            try:
                (folder / "jaw.txt").write_text("0", encoding="ascii")
                player_url = None
                args = [str(exe), stage, "-RenderOffScreen", "-Windowed", "-ResX=960", "-ResY=540",
                        "-ForceRes", "-NoSplash", "-Unattended"]
                env = {**os.environ, "ALTERIS_SESSION_DIR": str(folder)}
                if origin:
                    self.signalling, (player_url, streamer_url) = await launch_signalling(folder, token, origin)
                    args.append(f"-PixelStreamingURL={streamer_url}")
                    env["ALTERIS_PIXEL_STREAMING"] = "1"
                self.process = await asyncio.create_subprocess_exec(*args, cwd=exe.parent, env=env)
            except BaseException:
                await terminate(self.signalling)
                self.signalling = None
                shutil.rmtree(folder, ignore_errors=True)
                raise
            self.session, self.folder = (str(profile), token), folder
            self.touched = time.monotonic()
            self.watchdog = asyncio.create_task(self.expire(self.session))
            return token, player_url

    async def switch_stage(self, session, stage):
        async with self.lock:
            if self.session != session:
                raise LookupError("The Unreal session ended.")
            _, approved = self.binding(session[0], stage)
            if self.speech_clip and self.clip_status(session, self.speech_clip) in {"queued", "playing"}:
                raise RuntimeError("Wait for Unreal speech to finish before changing stages.")
            path = self.folder / "stage-to-load.txt"
            (self.folder / "stage.json").unlink(missing_ok=True)
            (self.folder / "speech-ready.txt").unlink(missing_ok=True)
            temporary = path.with_suffix(".tmp")
            temporary.write_text(approved, encoding="ascii")
            temporary.replace(path)

    async def expire(self, session):
        while self.session == session:
            await asyncio.sleep(5)
            if time.monotonic() - self.touched >= 25:
                await self.stop(session)
                return

    async def stop(self, session=None):
        async with self.lock:
            if not self.process or (session is not None and session != self.session):
                return
            if self.watchdog and self.watchdog != asyncio.current_task():
                self.watchdog.cancel()
            await terminate(self.process)
            await terminate(self.signalling)
            self.signalling = None
            self.speech_clip = None
            shutil.rmtree(self.folder, ignore_errors=True)
            self.process = self.folder = self.session = self.watchdog = None

    def frame(self, session, jaw, include_image=True, morphs=None, hidden=None, look=None):
        if self.session != session:
            raise LookupError("The Unreal session ended.")
        self.touched = time.monotonic()
        if self.process.returncode is not None:
            raise RuntimeError(f"Unreal exited with code {self.process.returncode}.")
        pose = dict(morphs or {}, jawOpen=jaw, hidden=hidden or [])
        if look is not None:
            pose["look"] = look
        for filename, content in (("jaw.txt", str(jaw)), ("pose.json", json.dumps(pose))):
            next_value = self.folder / (filename + ".tmp")
            next_value.write_text(content, encoding="ascii")
            try:
                next_value.replace(self.folder / filename)
            except PermissionError:
                pass  # The runtime may be reading the previous sample on Windows.
        error = self.folder / "error.txt"
        if error.is_file():
            raise RuntimeError(error.read_text(encoding="utf-8-sig"))
        if not include_image:
            if self.signalling is not None and self.signalling.returncode is not None:
                raise RuntimeError("The Pixel Streaming signalling server stopped.")
            return None
        path = self.folder / "frame.jpg"
        try:
            age = time.time() - path.stat().st_mtime
            if age > 10:
                raise RuntimeError("The Unreal viewport stopped delivering frames.")
            return path.read_bytes()
        except FileNotFoundError:
            return None

    def inspect(self, session):
        if self.session != session:
            raise LookupError("The Unreal session ended.")
        path = self.folder / "stage.json"
        if path.is_file():
            try:
                return json.loads(path.read_text(encoding="utf-8-sig"))
            except json.JSONDecodeError:
                return None
        return None

    def speech_ready(self, session):
        if self.session != session:
            raise LookupError("The Unreal session ended.")
        return self.signalling is not None and (self.folder / "speech-ready.txt").is_file()

    def queue_clip(self, session, audio):
        if not self.speech_ready(session):
            raise RuntimeError("The Unreal stage does not have a speech driver.")
        if self.speech_clip:
            state = self.clip_status(session, self.speech_clip)
            if state not in {"finished", "failed", "cancelled"}:
                raise RuntimeError("The Unreal speech driver is already playing a clip.")
            self.clear_clip(self.speech_clip)
        clip = str(uuid4())
        target = self.folder / (clip + ".wav")
        target.write_bytes(audio)
        temporary = self.folder / "speech-request.tmp"
        try:
            temporary.write_text(clip, encoding="ascii")
            temporary.replace(self.folder / "speech-request.txt")
        except OSError:
            target.unlink(missing_ok=True)
            raise
        self.speech_clip = clip
        return clip

    def clip_status(self, session, clip, cancel=False):
        if self.session != session or self.speech_clip != clip:
            raise LookupError("The Unreal speech clip is unavailable.")
        for state in ("finished", "failed", "cancelled", "playing"):
            if (self.folder / (clip + "." + state)).is_file():
                if state != "playing" or not cancel:
                    return state
        if cancel:
            (self.folder / (clip + ".cancel")).touch()
        return "queued"

    def clear_clip(self, clip):
        for suffix in ("wav", "cancel", "playing", "finished", "failed", "cancelled"):
            (self.folder / f"{clip}.{suffix}").unlink(missing_ok=True)
