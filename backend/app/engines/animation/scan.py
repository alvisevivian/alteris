import asyncio
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from uuid import uuid4

import psutil

from app.engines.animation.editor import editor_path, read_import, run_import
from app.engines.animation.rig_fit import read_fit, run_fit


def read_job(folder):
    return json.loads((folder / "job.json").read_text(encoding="utf-8"))


def write_job(folder, status):
    temp = folder / "job.tmp"
    temp.write_text(json.dumps(status), encoding="utf-8")
    temp.replace(folder / "job.json")


def run_scan(executable, folder, inputs, stop):
    status = read_job(folder)
    proc = None
    try:
        images = folder / "images"
        images.mkdir()
        for index, (source, extension) in enumerate(inputs):
            if stop.is_set():
                raise InterruptedError()
            target = images / f"{index:05d}{extension}"
            try:
                os.link(source, target)
            except OSError:
                shutil.copyfile(source, target)
        output = folder / "output"
        output.mkdir()
        status.update(stage="Running photogrammetry")
        write_job(folder, status)
        with (folder / "meshroom.log").open("wb") as log:
            proc = subprocess.Popen([str(executable), "-p", "photogrammetry", "-i", str(images),
                                     "-o", str(output), "--cache", str(folder / "cache"),
                                     "-s", str(folder / "scan.mg")], cwd=folder, stdout=log,
                                    stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
            while proc.poll() is None:
                if stop.wait(.25):
                    raise InterruptedError()
        if proc.returncode:
            raise RuntimeError(f"Meshroom exited with code {proc.returncode}. Inspect the processing log.")
        meshes = [str(file) for file in sorted(output.rglob("*")) if file.suffix.lower() in {".obj", ".fbx", ".ply"}
                  and file.is_file() and file.stat().st_size]
        if not meshes:
            raise ValueError("The pipeline completed without a published mesh. Check camera alignment and view overlap.")
        status.update(stage="Completed", meshes=meshes)
    except InterruptedError:
        status.update(stage="Cancelled")
    except (OSError, RuntimeError, ValueError) as exc:
        status.update(stage="Failed", error=str(exc))
    finally:
        if proc and proc.poll() is None:
            try:
                parent = psutil.Process(proc.pid)
                children = parent.children(recursive=True)
                parent.kill()
                for child in children:
                    try:
                        child.kill()
                    except psutil.NoSuchProcess:
                        pass
                psutil.wait_procs(children, timeout=5)
            except psutil.NoSuchProcess:
                pass
            proc.wait()
        status["ended"] = time.time()
        write_job(folder, status)


class ScanManager:
    def __init__(self):
        self.active = None
        self.editor = None
        self.fit = None

    def executable(self):
        path = os.environ.get("ALTERIS_MESHROOM_BATCH")
        return Path(path).resolve() if path and Path(path).is_file() else None

    def start(self, profile, parent, inputs):
        exe = self.executable()
        if not exe:
            raise ValueError("Set ALTERIS_MESHROOM_BATCH to the installed Meshroom 2025.1.0 batch executable.")
        if self.active and not self.active[2].done():
            raise ValueError("Another multiview reconstruction is running.")
        folder = parent / str(uuid4())
        folder.mkdir(parents=True)
        status = {"id": folder.name, "stage": "Preparing photos", "started": time.time(), "views": len(inputs)}
        write_job(folder, status)
        stop = threading.Event()
        task = asyncio.create_task(asyncio.to_thread(run_scan, exe, folder, inputs, stop))
        self.active = (profile, folder.name, task, stop)
        return status

    def fit_rig(self, profile, folder, source, config):
        if self.fit and not self.fit[2].done():
            raise ValueError("An offline rig fit is already active.")
        self.fit = (str(profile), folder.name, asyncio.create_task(run_fit(config, folder, source)))

    async def cancel_fit(self, profile=None, job=None):
        current = self.fit
        if current and not current[2].done() and (profile is None or profile == current[0]) and (job is None or job == current[1]):
            current[2].cancel()
            await asyncio.gather(current[2], return_exceptions=True)

    def import_mesh(self, profile, folder, rigged=False):
        editor = editor_path()
        if not editor:
            raise ValueError("Install Unreal Editor 5.6 or configure ALTERIS_UNREAL_ENGINE_ROOT.")
        if self.editor and not self.editor[2].done():
            raise ValueError("Another Unreal mesh import is active.")
        self.editor = (str(profile), folder.name, asyncio.create_task(run_import(editor, folder, rigged)))

    async def cancel_import(self, profile=None, job=None):
        current = self.editor
        if current and not current[2].done() and (profile is None or profile == current[0]) and (job is None or job == current[1]):
            current[2].cancel()
            await asyncio.gather(current[2], return_exceptions=True)

    async def cancel(self, profile=None, job=None):
        await self.cancel_import(profile, job)
        await self.cancel_fit(profile, job)
        active = self.active
        if active and (profile is None or profile == active[0]) and (job is None or job == active[1]):
            active[3].set()
            await active[2]

    def list(self, parent):
        jobs = []
        for record in parent.glob("*/job.json"):
            status = read_job(record.parent)
            if "ended" not in status and (not self.active or self.active[1] != status["id"]):
                status.update(stage="Interrupted", ended=record.stat().st_mtime)
            log = record.parent / "meshroom.log"
            if log.is_file():
                with log.open("rb") as stream:
                    stream.seek(max(0, log.stat().st_size - 1200))
                    status["log"] = stream.read().decode("utf-8", errors="replace")
            importing = bool(self.editor and self.editor[1] == status["id"] and not self.editor[2].done())
            status["unreal"] = read_import(record.parent, importing)
            fitting = bool(self.fit and self.fit[1] == status["id"] and not self.fit[2].done())
            status["fit"] = read_fit(record.parent, fitting)
            jobs.append(status)
        return sorted(jobs, key=lambda job: job["started"], reverse=True)
