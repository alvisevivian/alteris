import asyncio
import base64
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import PlainTextResponse

from app.api import avatar, cinematic, media, model_jobs, routes, scans, voice, workspace
from app.core.config import settings
from app.core.logging import configure_logging
from app.database.store import Store
from app.engines.animation.scan import ScanManager
from app.engines.animation.cinematic import CinematicRuntime
from app.engines.animation.bridge import AnimationBridge
from app.engines.animation.landmark import LandmarkAvatar
from app.engines.llm.ollama import OllamaEngine
from app.engines.stt.faster_whisper import FasterWhisperEngine
from app.engines.tts.chatterbox import ChatterboxEngine
from app.engines.tts.qwen import QwenTTSEngine
from app.orchestrator.session import SessionOrchestrator

ROOT = Path(__file__).resolve().parents[2]


class PrivateAccess:
    def __init__(self, app):
        self.app = app
        self.remote_host = os.environ.get("ALTERIS_REMOTE_HOST", "").lower()
        self.shared_login = os.environ.get('ALTERIS_SHARED_LOGIN') == '1'
        self.public_jobs = asyncio.Semaphore(3)
        username = os.environ.get('ALTERIS_REMOTE_USER', 'alteris')
        password = os.environ.get('ALTERIS_REMOTE_PASSWORD', '')
        configured = bool(username and password) and (len(password) >= 20 or self.shared_login)
        self.credential = base64.b64encode(f'{username}:{password}'.encode()).decode() if configured else ''

    async def __call__(self, scope, receive, send):
        if scope["type"] not in {"http", "websocket"}:
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        try:
            host = urlsplit("//" + headers.get("host", "")).hostname
        except ValueError:
            host = None
        local = host in {"localhost", "127.0.0.1", "::1"} and not any(
            key in headers for key in ("cf-connecting-ip", "cf-ray", "x-forwarded-host"))
        remote = bool(host and host == self.remote_host and self.credential)
        allowed = local or (remote and secrets.compare_digest(
            headers.get("authorization", "").encode("latin-1"), f"Basic {self.credential}".encode()))
        origin = headers.get("origin")
        same_site = not origin or origin == f"https://{headers.get('host')}" or (local and (
            origin == f"http://{headers.get('host')}" or origin in settings.origins))
        scope.setdefault('state', {})['workspace_shared'] = self.shared_login
        if allowed and same_site:
            if remote and self.shared_login:
                scope['state']['shared_remote'] = True
                return await self.shared_request(scope, receive, send, headers)
            return await self.app(scope, receive, send)
        if scope["type"] == "websocket":
            return await send({"type": "websocket.close", "code": 1008})
        if remote and not allowed:
            return await PlainTextResponse("Sign in to Alteris.", 401,
                headers={"WWW-Authenticate": 'Basic realm="Alteris", charset="UTF-8"', "Cache-Control": "no-store"})(scope, receive, send)
        return await PlainTextResponse("Alteris is private to this computer.", 403)(scope, receive, send)


    async def shared_request(self, scope, receive, send, headers):
        path = scope['path']
        if scope['type'] == 'websocket':
            return await send({'type': 'websocket.close', 'code': 1008})
        method = scope['method']

        async def reject(message, status):
            return await PlainTextResponse(message, status, headers={'Cache-Control': 'no-store'})(scope, receive, send)

        if method == 'DELETE' or path.startswith(('/api/v1/runtime/', '/api/v1/model-jobs')) or path in {
            '/api/v1/models/ollama', '/openapi.json', '/docs', '/redoc'
        }:
            return await reject('This operation is available on the host computer only.', 403)

        async def prevent_cache(message):
            if message['type'] == 'http.response.start':
                MutableHeaders(scope=message)['Cache-Control'] = 'private, no-store'
            await send(message)

        if method in {'POST', 'PUT', 'PATCH'} and path.startswith('/api/'):
            upload = method == 'POST' and (path.endswith('/media') or path == '/api/v1/transcribe')
            size = headers.get('content-length')
            if upload and (not size or not size.isdecimal()):
                return await reject('Upload length is required on the shared workspace.', 411)
            limit = (8 if path == '/api/v1/transcribe' else 50) * 1024 * 1024 if upload else 256 * 1024
            if size and size.isdecimal() and int(size) > limit:
                return await reject('This request exceeds the shared workspace size limit.', 413)
            if upload or path.endswith(('/avatar', '/voice-preview', '/speech', '/stream')):
                if self.public_jobs.locked():
                    return await reject('The shared engines are busy. Try again shortly.', 429)
                async with self.public_jobs:
                    return await self.app(scope, receive, prevent_cache)
        return await self.app(scope, receive, prevent_cache)


@asynccontextmanager
async def lifespan(app: FastAPI):
    data = (ROOT / "backend" / settings.data_dir).resolve()
    logs_dir = Path(os.environ.get('ALTERIS_LOG_DIR', ROOT / 'logs')).resolve()
    configure_logging(logs_dir)
    app.state.logs_dir = logs_dir
    await Store(data / "alteris.db").initialize()
    app.state.data_dir, app.state.db_path = data, data / "alteris.db"
    app.state.models_dir = ROOT / "models"
    app.state.models_dir.mkdir(exist_ok=True)
    app.state.llm = OllamaEngine(settings.ollama_url, settings.ollama_model)
    app.state.scans = ScanManager()
    app.state.cinematic = CinematicRuntime(data)
    app.state.bridge = AnimationBridge(settings.animation_bridge_url)
    app.state.orchestrator = SessionOrchestrator(app.state.llm)
    app.state.stt = FasterWhisperEngine(app.state.models_dir / "whisper-small")
    app.state.tts = QwenTTSEngine(app.state.models_dir / "qwen3-tts-0.6b")
    app.state.chatterbox = ChatterboxEngine(app.state.models_dir)
    app.state.avatar = LandmarkAvatar(app.state.models_dir / "face_landmarker.task")
    app.state.reconstruction_slots = asyncio.Semaphore(1)
    app.state.media_jobs = {}
    app.state.model_jobs = {}
    app.state.media_slots = asyncio.Semaphore(2)
    app.state.transcription_slots = asyncio.Semaphore(1)
    app.state.voice_slots = asyncio.Semaphore(1)
    app.state.lip_sync_slots = asyncio.Semaphore(1)
    app.state.active_conversations = set()
    app.state.last_inference, app.state.last_stt, app.state.last_tts = {}, None, {}
    yield
    await app.state.scans.cancel()
    await app.state.cinematic.stop()
    await asyncio.to_thread(app.state.chatterbox.unload)
    jobs = list(app.state.media_jobs.values())
    for _, stop in jobs:
        stop.set()
    downloads = list(app.state.model_jobs.values())
    for task, stop in downloads:
        stop.set()
        task.cancel()
    if jobs or downloads:
        await asyncio.gather(*(task for task, _ in jobs + downloads), return_exceptions=True)


app = FastAPI(title="Alteris Local API", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"], expose_headers=["X-Alteris-Audio-Metrics"])
app.add_middleware(PrivateAccess)
for router in (routes.router, workspace.router, media.router, voice.router, avatar.router, cinematic.router, scans.router, model_jobs.router):
    app.include_router(router, prefix="/api/v1")
