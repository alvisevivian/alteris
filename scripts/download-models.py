import argparse
import hashlib
from pathlib import Path
from urllib.request import urlopen

from huggingface_hub import snapshot_download

ROOT = Path(__file__).resolve().parents[1] / "models"
SPEECH = (
    ("Systran/faster-whisper-small", "536b0662742c02347bc0e980a01041f333bce120", "whisper-small",
     ("config.json", "model.bin", "tokenizer.json")),
    ("Qwen/Qwen3-TTS-12Hz-0.6B-Base", "5d83992436eae1d760afd27aff78a71d676296fc", "qwen3-tts-0.6b",
     ("config.json", "model.safetensors", "speech_tokenizer/model.safetensors")),
)
FACE_SHA = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
FACE_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verified(path, revision, names):
    for name in names:
        file = path / name
        metadata = path / ".cache" / "huggingface" / "download" / f"{name}.metadata"
        if not file.is_file() or not metadata.is_file():
            return False
        installed_revision, checksum, *_ = metadata.read_text(encoding="utf-8").splitlines()
        if installed_revision != revision:
            return False
        if len(checksum) == 64:
            valid = digest(file) == checksum
        else:
            header = f"blob {file.stat().st_size}\0".encode()
            valid = hashlib.sha1(header + file.read_bytes(), usedforsecurity=False).hexdigest() == checksum
        if not valid:
            return False
    return True


def main():
    ROOT.mkdir(exist_ok=True)
    parser = argparse.ArgumentParser()
    parser.add_argument("--advanced-voices", action="store_true")
    parser.add_argument("--chatterbox", action="store_true")
    parser.add_argument("--voice-conversion", action="store_true")
    args = parser.parse_args()
    if args.chatterbox:
        from app.engines.tts.catalog import (
            CHATTERBOX_CONVERSION_FILE, CHATTERBOX_FILES, CHATTERBOX_REPO, CHATTERBOX_REVISION,
        )
        from huggingface_hub import hf_hub_download

        path = ROOT / "chatterbox-multilingual"
        if not verified(path, CHATTERBOX_REVISION, CHATTERBOX_FILES):
            snapshot_download(CHATTERBOX_REPO, revision=CHATTERBOX_REVISION, local_dir=path,
                              allow_patterns=list(CHATTERBOX_FILES), max_workers=3, force_download=True)
        if not verified(path, CHATTERBOX_REVISION, CHATTERBOX_FILES):
            raise RuntimeError("Could not verify Chatterbox files.")
        hf_hub_download(CHATTERBOX_REPO, "Cangjie5_TC.json", revision=CHATTERBOX_REVISION, cache_dir=path)
        ref = path / "models--ResembleAI--chatterbox" / "refs" / "main"
        ref.parent.mkdir(parents=True, exist_ok=True)
        ref.write_text(CHATTERBOX_REVISION, encoding="utf-8")
        if args.voice_conversion and not verified(path, CHATTERBOX_REVISION, (CHATTERBOX_CONVERSION_FILE,)):
            snapshot_download(CHATTERBOX_REPO, revision=CHATTERBOX_REVISION, local_dir=path,
                              allow_patterns=[CHATTERBOX_CONVERSION_FILE], force_download=True)
            if not verified(path, CHATTERBOX_REVISION, (CHATTERBOX_CONVERSION_FILE,)):
                raise RuntimeError("Could not verify the Chatterbox voice conversion checkpoint.")
        print("Verified Chatterbox Multilingual v2.", flush=True)
        return
    choices = list(SPEECH)
    if args.advanced_voices:
        from app.engines.tts.catalog import REQUIRED, FOLDERS
        choices.extend([
            ("Qwen/Qwen3-TTS-12Hz-1.7B-Base", "fd4b254389122332181a7c3db7f27e918eec64e3", FOLDERS["base-1.7b"], REQUIRED),
            ("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", "5ecdb67327fd37bb2e042aab12ff7391903235d3", FOLDERS["design-1.7b"], REQUIRED),
        ])
    for repo, revision, folder, required in choices:
        path = ROOT / folder
        if not verified(path, revision, required):
            snapshot_download(repo, revision=revision, local_dir=path, max_workers=3, force_download=True)
        if not verified(path, revision, required):
            raise RuntimeError(f"Could not verify {repo}")
        print(f"Verified {repo}", flush=True)

    face = ROOT / "face_landmarker.task"
    if not face.is_file() or digest(face) != FACE_SHA:
        temporary = ROOT / "face_landmarker.task.download"
        with urlopen(FACE_URL, timeout=60) as response:
            temporary.write_bytes(response.read(5 * 1024 * 1024))
        if digest(temporary) != FACE_SHA:
            temporary.unlink(missing_ok=True)
            raise RuntimeError("The Face Landmarker file failed its checksum.")
        temporary.replace(face)
    print("Verified MediaPipe Face Landmarker.", flush=True)


if __name__ == "__main__":
    main()
