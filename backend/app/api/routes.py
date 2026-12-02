import asyncio
import importlib.metadata
import platform
import shutil
from datetime import datetime, timezone
from pathlib import Path

import httpx
import psutil
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from app.api.workspace import get_settings
from app.engines.animation.lipsync import executable
from app.engines.tts.catalog import FOLDERS, QWEN_DOWNLOADS, REQUIRED
from app.engines.llm.ollama import OllamaEngine

router = APIRouter()


def engine_status(request):
    state = request.app.state
    packages = {}
    for package in ("torch", "qwen-tts", "faster-whisper", "av", "pillow-heif", "mediapipe"):
        try:
            packages[package] = importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            packages[package] = None
    manifests = [
        ("Whisper Small", "whisper-small", ("model.bin", "config.json", "tokenizer.json")),
        ("Qwen3-TTS 0.6B Base", "qwen3-tts-0.6b", REQUIRED),
        ("Qwen3-TTS 1.7B Base", "qwen3-tts-1.7b", REQUIRED),
        ("Qwen3-TTS 1.7B VoiceDesign", "qwen3-tts-design-1.7b", REQUIRED),
    ]
    assets = []
    for name, folder, required in manifests:
        path = state.models_dir / folder
        installed = all((path / filename).is_file() and (path / filename).stat().st_size for filename in required)
        size = sum(file.stat().st_size for file in path.rglob("*") if file.is_file() and ".cache" not in file.parts)
        item = {"name": name, "installed": installed, "size": size}
        key = next((key for key, directory in FOLDERS.items() if directory == folder), None)
        if key in QWEN_DOWNLOADS:
            source, revision = QWEN_DOWNLOADS[key]
            item.update(id=key, source=source, revision=revision, license="Apache-2.0")
        assets.append(item)
    path = state.chatterbox.weights
    size = sum(file.stat().st_size for file in path.glob("*") if file.is_file())
    assets.append({"name": "Chatterbox Multilingual v2", "installed": state.chatterbox.installed(), "size": size})
    face = state.models_dir / "face_landmarker.task"
    assets.append({"name": "MediaPipe Face Landmarker", "installed": face.is_file(), "size": face.stat().st_size if face.is_file() else 0})
    return {"packages": packages, "assets": assets, "disk_free": shutil.disk_usage(state.models_dir).free}


@router.get('/access')
async def access(request: Request):
    return {'shared': getattr(request.state, 'workspace_shared', False),
            'host_controls': not getattr(request.state, 'shared_remote', False)}


@router.get("/health")
async def health(request: Request):
    config = await get_settings(request)
    llm = await OllamaEngine(config.ollama_url, config.model).readiness()
    local = engine_status(request)
    voice_models = {
        "base-0.6b": bool(local["packages"]["qwen-tts"] and local["assets"][1]["installed"]),
        "base-1.7b": bool(local["packages"]["qwen-tts"] and local["assets"][2]["installed"]),
        "chatterbox": request.app.state.chatterbox.installed(),
    }
    return {"status": "ready" if llm.get("ready") else "degraded", "llm": llm,
            "animation_bridge": await request.app.state.bridge.readiness(),
            "speech_recognition": bool(local["packages"]["faster-whisper"] and local["assets"][0]["installed"]),
            "voice_cloning": any(voice_models.values()), "voice_models": voice_models,
            "lip_sync": executable(request.app.state.data_dir).is_file()}


@router.get("/models")
async def models(request: Request):
    try:
        config = await get_settings(request)
        installed = await OllamaEngine(config.ollama_url, config.model).models()
    except httpx.HTTPError:
        return {"ollama": [], "ollama_error": "Ollama is unreachable.", **engine_status(request)}
    return {"ollama": installed, "ollama_error": None, **engine_status(request)}


@router.get("/diagnostics")
async def diagnostics(request: Request):
    gpu = {"available": False}
    try:
        import pynvml as nv

        nv.nvmlInit()
        try:
            handle = nv.nvmlDeviceGetHandleByIndex(0)
            memory = nv.nvmlDeviceGetMemoryInfo(handle)
            gpu = {"available": True, "name": nv.nvmlDeviceGetName(handle),
                   "vram_used_mb": round(memory.used / 1048576), "vram_total_mb": round(memory.total / 1048576),
                   "utilization": nv.nvmlDeviceGetUtilizationRates(handle).gpu,
                   "temperature_c": nv.nvmlDeviceGetTemperature(handle, nv.NVML_TEMPERATURE_GPU)}
        finally:
            nv.nvmlShutdown()
    except Exception:
        pass
    state = request.app.state
    return {"timestamp": datetime.now(timezone.utc).isoformat(), "platform": platform.platform(),
            "python": platform.python_version(), "ram": psutil.virtual_memory()._asdict(),
            "cpu_percent": psutil.cpu_percent(), "gpu": gpu, "inference": state.last_inference,
            "stt_ms": state.last_stt, "tts": state.last_tts, "active_media_jobs": len(state.media_jobs),
            **engine_status(request), **{"health": await health(request)}}


@router.get('/runtime/configuration')
async def runtime_configuration(request: Request):
    state = request.app.state
    return {'origin': str(request.base_url).rstrip('/'), 'data_dir': str(state.data_dir),
            'models_dir': str(state.models_dir), 'logs_dir': str(state.logs_dir),
            'python': platform.python_version()}


@router.get('/runtime/logs')
async def runtime_logs(request: Request):
    def tail(path: Path):
        if not path.is_file():
            return []
        with path.open('rb') as file:
            file.seek(max(0, path.stat().st_size - 32768))
            return file.read(32768).decode('utf-8', errors='replace').splitlines()[-60:]

    return await asyncio.to_thread(tail, request.app.state.logs_dir / 'backend.jsonl')


@router.post('/runtime/unload', status_code=204)
async def unload(request: Request):
    state = request.app.state
    if state.voice_slots.locked() or state.transcription_slots.locked() or state.active_conversations or state.media_jobs:
        raise HTTPException(409, 'Wait for local inference and media preparation to finish.')
    config = await get_settings(request)
    async with state.voice_slots:
        await asyncio.gather(asyncio.to_thread(state.tts.unload), asyncio.to_thread(state.chatterbox.unload),
                             asyncio.to_thread(state.stt.unload))
    try:
        await OllamaEngine(config.ollama_url, config.model).unload()
    except httpx.HTTPError as error:
        raise HTTPException(503, 'Speech engines were unloaded, but Ollama did not confirm unloading the model.') from error


class LegacyMessage(BaseModel):
    prompt: str = Field(min_length=1, max_length=20000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=200)


@router.websocket("/ws/conversation")
async def conversation(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            payload = LegacyMessage.model_validate(await websocket.receive_json())
            async for event in websocket.app.state.orchestrator.respond(payload.prompt, payload.history):
                await websocket.send_json(event)
    except WebSocketDisconnect:
        return
