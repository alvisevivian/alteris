import hashlib
from pathlib import Path

import httpx
import pytest

from app.engines.tts import download


@pytest.mark.asyncio
async def test_voice_download_verifies_pinned_file_and_rejects_tampering(tmp_path, monkeypatch):
    identifier = "base-1.7b"
    _, revision = download.QWEN_DOWNLOADS[identifier]
    content = b"synthetic checkpoint bytes"
    checksum = hashlib.sha256(content).hexdigest()
    payload = content

    def upstream(request):
        if request.url.path.startswith("/api/models"):
            assert f"/revision/{revision}" in request.url.path
            return httpx.Response(200, json={
                "sha": revision,
                "siblings": [{"rfilename": "model.safetensors", "size": len(content), "lfs": {"sha256": checksum}}],
            })
        assert f"/resolve/{revision}/" in request.url.path
        return httpx.Response(200, content=payload)

    original = httpx.AsyncClient
    monkeypatch.setattr(download.httpx, "AsyncClient", lambda **kwargs: original(
        **kwargs, transport=httpx.MockTransport(upstream),
    ))
    monkeypatch.setattr(download, "REQUIRED", ("model.safetensors",))
    reports = []

    async def report(*values):
        reports.append(values)

    assert await download.download_voice(identifier, tmp_path, report) == len(content)
    assert (tmp_path / "model.safetensors").read_bytes() == content
    metadata = tmp_path / Path(".cache/huggingface/download/model.safetensors.metadata")
    assert metadata.read_text().splitlines()[:2] == [revision, checksum]
    assert reports[0][2] == len(content)

    payload = b"x" * len(content)
    with pytest.raises(ValueError, match="checksum verification"):
        await download.download_voice(identifier, tmp_path, report)
