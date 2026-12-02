from pathlib import Path


def usable(stop):
    if stop is not None and stop.is_set():
        raise InterruptedError()


def pcm_audio(source, stop=None, max_seconds=180):
    import av
    import numpy as np

    rate = 16000
    chunks = []
    with source.open('rb') as binary, av.open(binary, options={'protocol_whitelist': 'pipe'}) as container:
        if not container.streams.audio:
            return None
        resampler = av.AudioResampler(format="s16", layout="mono", rate=rate)
        total = 0
        for frame in container.decode(audio=0):
            usable(stop)
            for converted in resampler.resample(frame):
                chunks.append(converted.to_ndarray().reshape(-1))
                total += converted.samples
            if total >= rate * max_seconds:
                break
    return np.concatenate(chunks)[:rate * max_seconds] if chunks else None


def decode_audio(source, output, stop):
    import wave

    import numpy as np

    rate = 16000
    samples = pcm_audio(source, stop)
    if samples is None:
        return None
    frame_size = 320
    windows = samples[:len(samples) // frame_size * frame_size].reshape(-1, frame_size)
    if not len(windows):
        return None
    rms = np.sqrt(np.mean(windows.astype("float32") ** 2, axis=1))
    threshold = max(120, min(1600, float(np.quantile(rms, 0.9)) * 0.12))
    sound = np.flatnonzero(rms > threshold)
    if not len(sound):
        return None
    # Prefer the densest 30-second region and keep the natural pauses inside it.
    span = min(len(rms), 1500)
    scores = np.convolve((rms > threshold).astype("int16"), np.ones(span, dtype="int16"), mode="valid")
    start = int(np.argmax(scores))
    kept = sound[(sound >= start) & (sound < start + span)]
    samples = samples[max(0, int(kept[0]) - 8) * frame_size:(int(kept[-1]) + 9) * frame_size]
    if len(samples) < rate:
        return None
    with wave.open(str(output), "wb") as target:
        target.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        target.writeframes(samples.astype("<i2").tobytes())
    return {"duration_seconds": round(len(samples) / rate, 2),
            "clipped_percent": round(float(np.mean(np.abs(samples.astype("int32")) >= 32760)) * 100, 2),
            "peak_dbfs": round(float(20 * np.log10(np.max(np.abs(samples.astype("float32"))) / 32768)), 1)}


def pictures(source, kind, stop):
    import av
    from PIL import Image, ImageOps

    if kind == "image":
        from pillow_heif import register_heif_opener

        register_heif_opener()
        with Image.open(source) as picture:
            if picture.width * picture.height > 55_000_000:
                raise ValueError("This image is too large to process.")
            return [ImageOps.exif_transpose(picture).convert("RGB")]
    collected = []
    with source.open('rb') as binary, av.open(binary, options={'protocol_whitelist': 'pipe'}) as container:
        if not container.streams.video:
            return collected
        stream = container.streams.video[0]
        duration = min((container.duration or 0) / 1e6, 180)
        for seconds in sorted({0, *[duration * fraction for fraction in (0.12, 0.3, 0.55, 0.8)]}):
            usable(stop)
            try:
                container.seek(int(seconds * 1e6))
            except (OSError, ValueError):
                if seconds:
                    continue
            for index, frame in enumerate(container.decode(video=0)):
                usable(stop)
                if frame.time is None or frame.time >= seconds or index >= 120:
                    width = min(frame.width, 1280)
                    height = max(1, round(width * frame.height / frame.width))
                    collected.append(frame.reformat(width=width, height=height).to_image())
                    break
    return collected


def prepare(source: Path, directory: Path, kind, stage, stop, stt, avatar):
    from PIL import ImageFilter, ImageStat

    details = {}
    if kind in {"audio", "video"}:
        stage("extracting")
        reference = directory / "reference.wav"
        audio = decode_audio(source, reference, stop)
        if audio:
            details["audio"] = audio
    if kind in {"image", "video"}:
        stage("screening")
        ranked = []
        for image in pictures(source, kind, stop):
            image.thumbnail((1600, 1600))
            gray = image.convert("L")
            gray.thumbnail((360, 360))
            light = ImageStat.Stat(gray).mean[0]
            sharp = ImageStat.Stat(gray.filter(ImageFilter.FIND_EDGES)).stddev[0]
            try:
                visibility = avatar.visibility(image)
            except (ImportError, OSError, RuntimeError):
                visibility = None
            score = sharp - abs(light - 128) / 6 + (visibility or 0) * 55
            ranked.append((score, image, light, sharp, visibility))
        frames = []
        for rank, (_, image, light, sharp, visibility) in enumerate(sorted(ranked, key=lambda item: item[0], reverse=True)[:3], 1):
            name = "frame.jpg" if rank == 1 else f"frame-{rank}.jpg"
            image.save(directory / name, quality=91)
            frames.append(name)
            details.setdefault("frame_quality", {})[name] = {
                "brightness": round(light, 1), "edge_detail": round(sharp, 1),
                "width": image.width, "height": image.height, "face_visibility": visibility,
            }
        if frames:
            details["frames"] = frames
    if "audio" in details:
        stage("transcribing")
        try:
            result = stt.transcribe(reference)
            details["audio"].update(transcript=result["text"], language=result["language"],
                                    speech_seconds=result["speech_seconds"])
        except (RuntimeError, ImportError, OSError):
            details["audio"]["transcription_warning"] = "Automatic transcription was unavailable. Enter a transcript in Voice Studio."
    if not details:
        raise ValueError("This file did not contain usable audio or an image frame.")
    return details
