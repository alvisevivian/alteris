from typing import Literal

CloneModel = Literal["base-0.6b", "base-1.7b"]
FOLDERS = {
    "base-0.6b": "qwen3-tts-0.6b",
    "base-1.7b": "qwen3-tts-1.7b",
    "design-1.7b": "qwen3-tts-design-1.7b",
}
REQUIRED = ("config.json", "model.safetensors", "generation_config.json", "merges.txt",
            "vocab.json", "tokenizer_config.json", "preprocessor_config.json",
            "speech_tokenizer/config.json", "speech_tokenizer/model.safetensors",
            "speech_tokenizer/preprocessor_config.json")


def installed(root, model):
    return all((root / FOLDERS[model] / name).is_file() and (root / FOLDERS[model] / name).stat().st_size > 0
               for name in REQUIRED)
