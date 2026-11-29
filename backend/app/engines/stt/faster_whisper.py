from pathlib import Path


class FasterWhisperEngine:
    """Loads faster-whisper only when STT is requested; import failures stay explicit."""
    def __init__(self, model_name: str = "large-v3-turbo", device: str = "cuda", compute_type: str = "float16"):
        self.model_name, self.device, self.compute_type, self._model = model_name, device, compute_type, None
    def _load(self):
        if self._model is None:
            from faster_whisper import WhisperModel
            self._model = WhisperModel(self.model_name, device=self.device, compute_type=self.compute_type)
        return self._model
    def transcribe(self, path: Path, language: str | None = None) -> dict:
        segments, info = self._load().transcribe(str(path), language=language, vad_filter=True)
        return {"text": " ".join(s.text.strip() for s in segments), "language": info.language, "duration": info.duration}
