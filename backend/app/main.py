from contextlib import asynccontextmanager
from pathlib import Path
import aiosqlite
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import router
from app.core.config import settings
from app.core.logging import configure_logging
from app.database.store import Store
from app.engines.animation.bridge import AnimationBridge
from app.engines.llm.ollama import OllamaEngine
from app.orchestrator.session import SessionOrchestrator

@asynccontextmanager
async def lifespan(app: FastAPI):
    root=Path(__file__).resolve().parents[2]; data=(root/settings.data_dir).resolve(); configure_logging((root/"../logs").resolve())
    store=Store(data/"alteris.db"); await store.initialize()
    app.state.data_dir=data; app.state.db_path=data/"alteris.db"
    app.state.llm=OllamaEngine(settings.ollama_url,settings.ollama_model); app.state.bridge=AnimationBridge(settings.animation_bridge_url); app.state.orchestrator=SessionOrchestrator(app.state.llm)
    yield

app=FastAPI(title="Alteris Local API",version="0.1.0",lifespan=lifespan)
app.add_middleware(CORSMiddleware,allow_origins=settings.origins,allow_credentials=True,allow_methods=["*"],allow_headers=["*"])
app.include_router(router, prefix="/api/v1")
