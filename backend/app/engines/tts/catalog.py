from typing import Literal

CloneModel = Literal["base-0.6b", "base-1.7b", "chatterbox"]
CHATTERBOX_FILES = {
    "ve.pt": 5698626,
    "s3gen.pt": 1057165844,
    "t3_mtl23ls_v2.safetensors": 2143989752,
    "grapheme_mtl_merged_expanded_v1.json": 69989,
}
CHATTERBOX_CONVERSION_FILE = "s3gen.safetensors"
CHATTERBOX_CONVERSION_SIZE = 1056484620
CHATTERBOX_LANGUAGES = frozenset("ar da de el en es fi fr he hi it ja ko ms nl no pl pt ru sv sw tr zh".split())
CHATTERBOX_REPO = "ResembleAI/chatterbox"
CHATTERBOX_REVISION = "5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18"
FOLDERS = {
    "base-0.6b": "qwen3-tts-0.6b",
    "base-1.7b": "qwen3-tts-1.7b",
    "design-1.7b": "qwen3-tts-design-1.7b",
}
QWEN_DOWNLOADS = {
    "base-1.7b": ("Qwen/Qwen3-TTS-12Hz-1.7B-Base", "fd4b254389122332181a7c3db7f27e918eec64e3"),
    "design-1.7b": ("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", "5ecdb67327fd37bb2e042aab12ff7391903235d3"),
}
REQUIRED = ("config.json", "model.safetensors", "generation_config.json", "merges.txt",
            "vocab.json", "tokenizer_config.json", "preprocessor_config.json",
            "speech_tokenizer/config.json", "speech_tokenizer/model.safetensors",
            "speech_tokenizer/preprocessor_config.json")


def installed(root, model):
    return all((root / FOLDERS[model] / name).is_file() and (root / FOLDERS[model] / name).stat().st_size > 0
               for name in REQUIRED)
