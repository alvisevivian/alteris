import json
import sys
import traceback
from pathlib import Path


def main():
    wire = sys.stdout
    sys.stdout = sys.stderr
    import soundfile
    import torch
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    if not torch.cuda.is_available():
        raise RuntimeError("Chatterbox CUDA is unavailable.")
    weights = Path(sys.argv[1])
    model = ChatterboxMultilingualTTS.from_local(weights, "cuda:0")
    reference_key = None
    for line in sys.stdin:
        try:
            request = json.loads(line)
            reference = Path(request["reference"])
            key = reference, reference.stat().st_mtime_ns
            language = request["language"]
            if language not in model.get_supported_languages():
                raise ValueError(f"Chatterbox does not support the selected profile language: {language}.")
            torch.cuda.reset_peak_memory_stats(0)
            options = request["options"]
            if reference_key != key:
                with torch.inference_mode():
                    model.prepare_conditionals(str(reference), exaggeration=options["exaggeration"])
                reference_key = key
            audio = model.generate(
                request["text"], language_id=language, exaggeration=options["exaggeration"],
                cfg_weight=options["guidance"], temperature=options["temperature"],
                top_p=options["top_p"], repetition_penalty=options["repetition_penalty"],
            ).squeeze(0).numpy()
            if audio.size == 0:
                raise RuntimeError("Chatterbox returned empty audio.")
            soundfile.write(request["output"], audio, model.sr, subtype="PCM_16")
            result = {"audio_seconds": audio.size / model.sr, "device": "cuda:0",
                      "peak_vram_mb": round(torch.cuda.max_memory_allocated(0) / 1048576)}
        except Exception as exc:
            traceback.print_exc()
            result = {"error": str(exc)}
        print(json.dumps(result), file=wire, flush=True)


if __name__ == "__main__":
    main()
