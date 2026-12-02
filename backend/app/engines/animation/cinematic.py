import asyncio
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path
from uuid import uuid4


class CinematicRuntime:
    """One local packaged UE process, leased by one browser view."""
    def __init__(self, data: Path):
        self.data = data
        self.lock = asyncio.Lock()
        self.process = None
        self.session = None
        self.folder = None
        self.watchdog = None
        self.touched = 0.0

    def binding(self, profile):
        manifest = self.data / "unreal-profiles.json"
        if sys.platform != "win32" or not manifest.is_file():
            raise ValueError("Install and bind a packaged Unreal 5.6 character stage on Windows first.")
        config = json.loads(manifest.read_text(encoding="utf-8-sig"))
        exe = Path(config["executable"])
        stage = config["profiles"].get(str(profile), "")
        if not exe.is_absolute() or not exe.is_file() or exe.name.lower() != "alteris.exe":
            raise ValueError("The configured packaged Alteris executable is missing.")
        if not re.fullmatch(r"/Game/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_]+", stage):
            raise ValueError("This profile has no prepared Unreal stage.")
        return exe, stage

    async def start(self, profile):
        async with self.lock:
            if self.process is not None:
                raise RuntimeError("Another Unreal view is open. Close it before switching.")
            exe, stage = self.binding(profile)
            token = str(uuid4())
            folder = self.data / "unreal-sessions" / token
            folder.mkdir(parents=True)
            try:
                (folder / "jaw.txt").write_text("0", encoding="ascii")
                self.process = await asyncio.create_subprocess_exec(
                    str(exe), stage, "-RenderOffScreen", "-Windowed",
                    "-ResX=960", "-ResY=540", "-ForceRes", "-NoSplash", "-Unattended", cwd=exe.parent,
                    env={**os.environ, "ALTERIS_SESSION_DIR": str(folder)})
            except BaseException:
                shutil.rmtree(folder, ignore_errors=True)
                raise
            self.session, self.folder = (str(profile), token), folder
            self.touched = time.monotonic()
            self.watchdog = asyncio.create_task(self.expire(self.session))
            return token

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
            if self.process.returncode is None:
                try:
                    self.process.terminate()
                    await asyncio.wait_for(self.process.wait(), 5)
                except asyncio.TimeoutError:
                    self.process.kill()
                    await self.process.wait()
                except ProcessLookupError:
                    pass
            shutil.rmtree(self.folder, ignore_errors=True)
            self.process = self.folder = self.session = self.watchdog = None

    def frame(self, session, jaw):
        if self.session != session:
            raise LookupError("The Unreal session ended.")
        self.touched = time.monotonic()
        if self.process.returncode is not None:
            raise RuntimeError(f"Unreal exited with code {self.process.returncode}.")
        next_value = self.folder / "jaw.tmp"
        next_value.write_text(str(jaw), encoding="ascii")
        try:
            next_value.replace(self.folder / "jaw.txt")
        except PermissionError:
            pass  # The runtime may be reading the previous sample on Windows.
        error = self.folder / "error.txt"
        if error.is_file():
            raise RuntimeError(error.read_text(encoding="utf-8-sig"))
        path = self.folder / "frame.jpg"
        try:
            age = time.time() - path.stat().st_mtime
            if age > 10:
                raise RuntimeError("The Unreal viewport stopped delivering frames.")
            return path.read_bytes()
        except FileNotFoundError:
            return None
