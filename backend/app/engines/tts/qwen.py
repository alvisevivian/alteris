import threading
import time
from pathlib import Path

from app.engines.tts.catalog import FOLDERS, installed
from app.engines.tts.tuning import VoiceTuning, render_wave


class QwenTTSEngine:
    def __init__(self, weights: Path):
        self.root = weights.parent
        self.loaded = None
        self.model = None
        self.prompt_key = None
        self.prompt = None
        self.lock = threading.Lock()

    def synthesize(self, text: str, reference: Path | None, transcript: str, language: str, output: Path,
                   tuning: VoiceTuning | None = None, direction: str | None = None):
        import soundfile
        import torch
        from qwen_tts import Qwen3TTSModel

        started = time.perf_counter()
        with self.lock, torch.inference_mode():
            if not torch.cuda.is_available():
                raise RuntimeError("CUDA is unavailable for Qwen3-TTS.")
            selected = "design-1.7b" if direction else (tuning or VoiceTuning()).model
            if not installed(self.root, selected):
                raise RuntimeError("Qwen3-TTS weights are missing.")
            torch.cuda.reset_peak_memory_stats(0)
            if self.loaded != selected:
                self.model = self.prompt = self.prompt_key = self.loaded = None
                torch.cuda.empty_cache()
                self.model = Qwen3TTSModel.from_pretrained(
                    str(self.root / FOLDERS[selected]), device_map="cuda:0", dtype=torch.bfloat16,
                    attn_implementation="sdpa", local_files_only=True,
                )
                self.loaded = selected
            supported = {"en": "English", "it": "Italian", "zh": "Chinese", "ja": "Japanese", "ko": "Korean",
                         "de": "German", "fr": "French", "ru": "Russian", "pt": "Portuguese", "es": "Spanish"}
            options = (tuning or VoiceTuning()).generation()
            language_name = supported.get(language.split("-")[0], "Auto")
            if direction:
                waves, rate = self.model.generate_voice_design(text=text, language=language_name,
                                                              instruct=direction, **options)
            else:
                key = (reference, reference.stat().st_mtime_ns, transcript)
                if self.prompt_key != key:
                    audio, rate = soundfile.read(reference)
                    self.prompt = self.model.create_voice_clone_prompt(ref_audio=(audio, rate), ref_text=transcript,
                                                                      x_vector_only_mode=not bool(transcript.strip()))
                    self.prompt_key = key
                waves, rate = self.model.generate_voice_clone(text=text, language=language_name,
                                                             voice_clone_prompt=self.prompt, **options)
            if not len(waves[0]):
                raise RuntimeError("The voice model returned empty audio.")
            audio = waves[0]
            peak_vram = round(torch.cuda.max_memory_allocated(0) / 1048576)
        if tuning:
            audio = render_wave(audio, rate, tuning)
        soundfile.write(output, audio, rate, format='WAV', subtype='PCM_16')
        elapsed = time.perf_counter() - started
        duration = len(audio) / rate
        return {"latency_ms": round(elapsed * 1000), "audio_seconds": round(duration, 2),
                "real_time_factor": round(elapsed / duration, 3), "device": "cuda:0", "model": selected, "peak_vram_mb": peak_vram}

    def unload(self):
        with self.lock:
            if self.model is None:
                return
            import torch

            self.loaded = None
            self.model = self.prompt = self.prompt_key = None
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
