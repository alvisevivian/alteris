import hashlib
import shutil
import time

import httpx

from app.engines.tts.catalog import QWEN_DOWNLOADS, REQUIRED


async def download_voice(model, folder, report):
    repo, revision = QWEN_DOWNLOADS[model]
    base = f"https://huggingface.co/{repo}/resolve/{revision}"
    async with httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(60, connect=10)) as client:
        response = await client.get(f"https://huggingface.co/api/models/{repo}/revision/{revision}?blobs=true")
        response.raise_for_status()
        manifest = response.json()
        if manifest["sha"] != revision:
            raise ValueError("The voice model manifest has an unexpected revision.")
        files = {item["rfilename"]: item for item in manifest["siblings"]}
        total = sum(files[name]["size"] for name in REQUIRED)
        if shutil.disk_usage(folder).free < total:
            raise ValueError("There is not enough space for this voice model.")
        downloaded = 0
        started = last_report = time.monotonic()
        await report("Downloading", 0, total, 0)
        for name in REQUIRED:
            item = files[name]
            size = item["size"]
            big = item.get("lfs")
            expected = big["sha256"] if big else item["blobId"]
            digest = hashlib.sha256() if big else hashlib.sha1(f"blob {size}\0".encode(), usedforsecurity=False)
            destination = folder / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            written = 0
            async with client.stream("GET", f"{base}/{name}") as stream:
                stream.raise_for_status()
                with destination.open("wb") as target:
                    async for chunk in stream.aiter_bytes(1024 * 1024):
                        written += len(chunk)
                        if written > size:
                            raise ValueError(f"{name} exceeded its declared size.")
                        digest.update(chunk)
                        target.write(chunk)
                        now = time.monotonic()
                        if now - last_report >= .4:
                            count = downloaded + written
                            await report("Downloading " + name, count, total, round(count / (now - started)))
                            last_report = now
            if written != size or digest.hexdigest() != expected:
                raise ValueError(f"{name} failed checksum verification.")
            metadata = folder / ".cache" / "huggingface" / "download" / f"{name}.metadata"
            metadata.parent.mkdir(parents=True, exist_ok=True)
            metadata.write_text(f"{revision}\n{expected}\n{time.time()}\n", encoding="utf-8")
            downloaded += written
        return total
