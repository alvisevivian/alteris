import os
import threading
import time
from pathlib import Path

from app.engines.media import pcm_audio


class FasterWhisperEngine:
    def __init__(self, path: Path):
        self.path = path
        self.model = None
        self.device = None
        self.lock = threading.Lock()
        self.dll_directory = None

    def _load(self, device):
        from faster_whisper import WhisperModel

        if device == "cuda" and os.name == "nt" and self.dll_directory is None:
            import torch

            folder = str(Path(torch.__file__).parent / "lib")
            self.dll_directory = os.add_dll_directory(folder)
        self.model = WhisperModel(str(self.path), device=device,
                                  compute_type="float16" if device == "cuda" else "int8", local_files_only=True)
        self.device = device

    def transcribe(self, path: Path, language: str | None = None) -> dict:
        if not (self.path / "model.bin").is_file():
            raise RuntimeError("The Whisper model is missing.")
        started = time.perf_counter()
        with self.lock:
            try:
                return self._transcribe(path, language, started)
            except RuntimeError:
                if self.device == "cpu":
                    raise
                self._load("cpu")
                return self._transcribe(path, language, started)

    def unload(self):
        with self.lock:
            if self.model is not None:
                self.model.model.unload_model()
                self.model = self.device = None

    def _transcribe(self, path, language, started):
        if self.model is None:
            import ctranslate2

            self._load("cuda" if ctranslate2.get_cuda_device_count() else "cpu")
        audio = pcm_audio(path, max_seconds=95)
        if audio is None:
            raise ValueError('This recording does not contain audio.')
        samples = audio.astype('float32') / 32768
        segments, info = self.model.transcribe(samples, language=language, vad_filter=True, beam_size=3)
        text = " ".join(segment.text.strip() for segment in segments)
        return {"text": text, "language": info.language, "duration": info.duration,
                "speech_seconds": round(info.duration_after_vad, 2), "device": self.device,
                "latency_ms": round((time.perf_counter() - started) * 1000)}
