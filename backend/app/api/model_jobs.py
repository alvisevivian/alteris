import asyncio
import json
import logging
import shutil
import tempfile
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, StringConstraints

from app.api.workspace import database, get_settings, now, row, rows
from app.engines.llm.ollama import OllamaEngine, is_cloud
from app.engines.tts.catalog import FOLDERS, QWEN_DOWNLOADS, installed as voice_installed
from app.engines.tts.download import download_voice

router = APIRouter()
logger = logging.getLogger(__name__)
ModelName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150,
    pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._-]*(/[a-zA-Z0-9][a-zA-Z0-9._-]*)?(:[a-zA-Z0-9][a-zA-Z0-9._-]*)?$")]


class ModelRequest(BaseModel):
    name: ModelName


async def job_state(request, job, **fields):
    async with database(request) as db:
        await db.execute(f"UPDATE model_jobs SET {','.join(key+'=?' for key in fields)} WHERE id=?",
                         (*fields.values(), job))
        await db.commit()


async def pull(request, job, model, endpoint, stopped):
    layers = {}
    loop = asyncio.get_running_loop()
    started = loop.time()
    previous = started - 1
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=5), trust_env=False) as client:
            async with client.stream("POST", f"{endpoint}/api/pull",
                                     json={"model": model, "stream": True}) as response:
                response.raise_for_status()
                finished = False
                async for line in response.aiter_lines():
                    if stopped.is_set():
                        raise asyncio.CancelledError
                    if not line:
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise ValueError(str(data["error"])[:300])
                    status = data.get("status", "Downloading")
                    digest = data.get("digest")
                    total = data.get("total", 0)
                    completed = data.get("completed", 0)
                    if digest and total:
                        layers[digest] = min(total, completed)
                    downloaded = sum(layers.values())
                    elapsed = loop.time() - started
                    if loop.time() - previous >= .4 or status == "success":
                        await job_state(request, job, stage="downloading", status=status[:160],
                                        downloaded=downloaded, layer_done=completed, layer_total=total,
                                        bytes_per_second=round(downloaded / max(elapsed, .01)))
                        previous = loop.time()
                    if status == "success":
                        finished = True
                if not finished:
                    raise RuntimeError("The download ended without verification.")
        installed = await OllamaEngine(endpoint, model).models()
        canonical = model if ":" in model else model + ":latest"
        match = next((item for item in installed if item["name"] == canonical), None)
        if not match:
            raise RuntimeError("Ollama did not report this model after downloading.")
        await job_state(request, job, stage="ready", status="Verified by Ollama", downloaded=match["size"],
                        layer_done=0, layer_total=0, ended=now())
    except asyncio.CancelledError:
        await job_state(request, job, stage="cancelled", status="Download cancelled", ended=now())
    except Exception as exc:
        logger.exception("Model download failed for %s", model)
        error = str(exc) if isinstance(exc, ValueError) else "Ollama could not complete or verify the model download."
        await job_state(request, job, stage="failed", status=error, ended=now())
    finally:
        request.app.state.model_jobs.pop(job, None)


async def pull_voice(request, job, model):
    root = request.app.state.models_dir

    async def report(label, downloaded, total, speed):
        await job_state(request, job, stage="downloading", status=label, downloaded=downloaded,
                        layer_done=downloaded, layer_total=total, bytes_per_second=speed)

    try:
        folder = Path(tempfile.mkdtemp(prefix=".voice-download-", dir=root))
        try:
            total = await download_voice(model, folder, report)
            target = root / FOLDERS[model]
            if target.exists():
                raise ValueError("Remove the partial local copy before installing this model.")
            folder.rename(target)
        finally:
            shutil.rmtree(folder, ignore_errors=True)
        await job_state(request, job, stage="ready", status="Verified SHA checksums", downloaded=total,
                        layer_done=0, layer_total=0, ended=now())
    except asyncio.CancelledError:
        await job_state(request, job, stage="cancelled", status="Download cancelled", ended=now())
    except Exception as exc:
        logger.exception("Voice model download failed for %s", model)
        error = str(exc) if isinstance(exc, ValueError) else "Could not download or verify the pinned checkpoint."
        await job_state(request, job, stage="failed", status=error, ended=now())
    finally:
        request.app.state.model_jobs.pop(job, None)


@router.get("/model-jobs")
async def jobs(request: Request):
    async with database(request) as db:
        return await rows(db, "SELECT * FROM model_jobs ORDER BY submitted DESC LIMIT 20")


@router.post("/model-jobs", status_code=202)
async def begin(request: Request, body: ModelRequest):
    voice = body.name.removeprefix("voice:") if body.name.startswith("voice:") else None
    if voice and voice not in QWEN_DOWNLOADS:
        raise HTTPException(422, "Choose a supported optional voice checkpoint.")
    if voice:
        if voice_installed(request.app.state.models_dir, voice):
            raise HTTPException(409, "This voice model is already installed.")
        name = body.name
    else:
        config = await get_settings(request)
        try:
            installed = await OllamaEngine(config.ollama_url, config.model).models()
        except httpx.HTTPError as error:
            raise HTTPException(503, "Ollama is unreachable.") from error
        name = body.name if ":" in body.name else body.name + ":latest"
        if is_cloud(name):
            raise HTTPException(422, 'Alteris downloads local models only.')
        if any(item["name"] == name for item in installed):
            raise HTTPException(409, "This model is already installed.")
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        if await (await db.execute("SELECT id FROM model_jobs WHERE stage IN ('queued','downloading')")).fetchone():
            raise HTTPException(409, "Another model download is active.")
        job, stamp = str(uuid4()), now()
        await db.execute("INSERT INTO model_jobs (id, model, stage, status, submitted) VALUES (?,?,'queued','Queued',?)",
                         (job, name, stamp))
        await db.commit()
        started = await row(db, "SELECT * FROM model_jobs WHERE id=?", (job,))
    stop = asyncio.Event()
    download = pull_voice(request, job, voice) if voice else pull(request, job, name, config.ollama_url, stop)
    request.app.state.model_jobs[job] = (asyncio.create_task(download), stop)
    return started


@router.post("/model-jobs/{key}/cancel", status_code=204)
async def cancel(request: Request, key: UUID):
    current = request.app.state.model_jobs.get(str(key))
    if not current:
        raise HTTPException(409, "This download is no longer active.")
    task, stop = current
    stop.set()
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    request.app.state.model_jobs.pop(str(key), None)
    async with database(request) as db:
        await db.execute("UPDATE model_jobs SET stage='cancelled',status='Download connection closed',ended=? "
                         "WHERE id=? AND stage IN ('queued','downloading')", (now(), str(key)))
        await db.commit()


@router.delete("/models/ollama", status_code=204)
async def delete(request: Request, body: ModelRequest):
    config = await get_settings(request)
    if body.name == config.model or request.app.state.active_conversations or request.app.state.model_jobs:
        raise HTTPException(409, "Choose another active model and finish conversations and downloads before deleting.")
    try:
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.request("DELETE", f"{config.ollama_url}/api/delete", json={"model": body.name})
            response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise HTTPException(404 if exc.response.status_code == 404 else 502, "Ollama could not delete this model.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(503, "Ollama is unreachable.") from exc


@router.delete("/models/voice/{model}", status_code=204)
async def delete_voice(request: Request, model: str):
    if model not in QWEN_DOWNLOADS:
        raise HTTPException(422, "Only optional Qwen checkpoints can be removed here.")
    state = request.app.state
    if state.voice_slots.locked() or state.model_jobs:
        raise HTTPException(409, "Wait for local generation and downloads to finish.")
    async with state.voice_slots:
        async with database(request) as db:
            await db.execute("BEGIN IMMEDIATE")
            if await (await db.execute("SELECT id FROM model_jobs WHERE stage IN ('queued','downloading')")).fetchone():
                raise HTTPException(409, "Wait for model downloads to finish.")
            path = state.models_dir / FOLDERS[model]
            if not path.is_dir():
                raise HTTPException(404, "This voice checkpoint is unavailable.")
            if state.tts.loaded == model:
                await asyncio.to_thread(state.tts.unload)
            await asyncio.to_thread(shutil.rmtree, path)
