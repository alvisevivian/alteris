from pathlib import Path


class QwenTTSEngine:
    """Adapter boundary: Qwen-TTS package/API evolves, so installation verifies it before enabling previews."""
    def __init__(self, model_id: str): self.model_id = model_id
    def synthesize(self, text: str, reference_audio: Path, transcript: str, output: Path) -> Path:
        raise NotImplementedError("Install a verified Qwen3-TTS runtime and implement its pinned API adapter; see docs/VOICE_CLONING.md")
