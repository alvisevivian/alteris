import json
import os
import subprocess
import time
from pathlib import Path
from queue import Empty, Queue
from threading import Thread

from app.engines.tts.catalog import CHATTERBOX_CONVERSION_FILE, CHATTERBOX_CONVERSION_SIZE, CHATTERBOX_FILES
from app.engines.tts.tuning import render_wave


class ChatterboxEngine:
    def __init__(self, models: Path):
        root = models.parent
        self.python = Path(os.environ.get(
            "ALTERIS_CHATTERBOX_PYTHON",
            root / "data/tools/chatterbox/Scripts/python.exe",
        ))
        self.weights = models / "chatterbox-multilingual"
        self.worker = root / "scripts" / "chatterbox-worker.py"
        self.process = None
        self.replies = None

    def installed(self):
        return self.python.is_file() and all(
            (self.weights / name).is_file() and (self.weights / name).stat().st_size == size
            for name, size in CHATTERBOX_FILES.items()
        )

    def can_convert(self):
        path = self.weights / CHATTERBOX_CONVERSION_FILE
        return self.installed() and path.is_file() and path.stat().st_size == CHATTERBOX_CONVERSION_SIZE

    def start(self):
        if self.process is not None and self.process.poll() is None:
            return
        env = {**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "PYTHONUTF8": "1"}
        process = subprocess.Popen(
            [str(self.python.resolve()), "-u", str(self.worker), str(self.weights)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            text=True, encoding="utf-8", env=env,
        )
        self.process = process
        replies = self.replies = Queue()

        def read():
            try:
                for line in process.stdout:
                    replies.put(line)
            finally:
                replies.put(None)

        Thread(target=read, daemon=True).start()

    def synthesize(self, text, reference, transcript, language, output, tuning, direction=None):
        request = {"text": text, "language": language.split("-")[0]}
        return self.generate(request, reference, output, tuning, "chatterbox")

    def convert(self, designed_audio, reference, output, tuning):
        if not self.can_convert():
            raise RuntimeError("Install the optional Chatterbox voice conversion weights.")
        return self.generate({"source_audio": str(designed_audio)}, reference, output, tuning, "chatterbox-conversion")

    def generate(self, payload, reference, output, tuning, mode):
        if not self.installed():
            raise RuntimeError("Run scripts/install-chatterbox.ps1 to install this local engine.")
        started = time.perf_counter()
        self.start()
        request = {**payload, "reference": str(reference), "output": str(output), "options": tuning.model_dump()}
        try:
            self.process.stdin.write(json.dumps(request) + "\n")
            self.process.stdin.flush()
            line = self.replies.get(timeout=180)
            if line is None:
                raise RuntimeError("The Chatterbox process exited.")
            reply = json.loads(line)
            if not isinstance(reply, dict):
                raise ValueError("Invalid Chatterbox response.")
        except (OSError, ValueError, Empty, RuntimeError) as exc:
            self.unload()
            raise RuntimeError("Chatterbox did not complete local generation.") from exc
        if reply.get("error"):
            raise RuntimeError(reply["error"])
        if tuning.pitch or tuning.speed != 1 or tuning.volume_db or tuning.max_pause_ms:
            import soundfile

            audio, rate = soundfile.read(output)
            changed = render_wave(audio, rate, tuning)
            soundfile.write(output, changed, rate, subtype="PCM_16")
            reply["audio_seconds"] = changed.size / rate
        elapsed = time.perf_counter() - started
        return {**reply, "latency_ms": round(elapsed * 1000),
                "real_time_factor": round(elapsed / reply["audio_seconds"], 3),
                "model": mode}

    def unload(self):
        process = self.process
        self.process = self.replies = None
        if process is not None:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            process.stdin.close()
            process.stdout.close()
