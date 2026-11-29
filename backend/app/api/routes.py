import platform, time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
import aiosqlite
import psutil
from fastapi import APIRouter, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

router = APIRouter()

class ProfileCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    language: str = "en"
    consent_voice: bool = False
    consent_likeness: bool = False

class MessageIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=20000)
    history: list[dict[str, str]] = []

@router.get("/health")
async def health(request: Request):
    llm = await request.app.state.llm.readiness()
    bridge = await request.app.state.bridge.readiness()
    return {"status":"ready" if llm.get("ready") else "degraded", "llm":llm, "animation_bridge":bridge}

@router.get("/diagnostics")
async def diagnostics(request: Request):
    gpu = {"available":False}
    try:
        from pynvml import nvmlDeviceGetHandleByIndex, nvmlDeviceGetMemoryInfo, nvmlDeviceGetName, nvmlInit
        nvmlInit(); handle=nvmlDeviceGetHandleByIndex(0); memory=nvmlDeviceGetMemoryInfo(handle)
        gpu={"available":True,"name":nvmlDeviceGetName(handle),"vram_used_mb":round(memory.used/1048576),"vram_total_mb":round(memory.total/1048576)}
    except Exception as exc: gpu["error"] = str(exc)
    return {"timestamp":datetime.now(timezone.utc).isoformat(),"platform":platform.platform(),"python":platform.python_version(),"ram":psutil.virtual_memory()._asdict(),"gpu":gpu,"llm":await request.app.state.llm.readiness(),"animation":await request.app.state.bridge.readiness()}

@router.get("/profiles")
async def profiles(request: Request):
    async with aiosqlite.connect(request.app.state.db_path) as db:
        cursor=await db.execute("SELECT id,name,language,consent_voice,consent_likeness,voice_approved,face_approved,created_at FROM profiles ORDER BY created_at DESC")
        return [dict(zip([x[0] for x in cursor.description], row)) for row in await cursor.fetchall()]

@router.post("/profiles", status_code=201)
async def create_profile(payload: ProfileCreate, request: Request):
    if not (payload.consent_voice or payload.consent_likeness):
        raise HTTPException(400, "At least one explicit authorized-replica consent is required.")
    profile_id, now = str(uuid4()), datetime.now(timezone.utc).isoformat()
    async with aiosqlite.connect(request.app.state.db_path) as db:
        await db.execute("INSERT INTO profiles (id,name,language,consent_voice,consent_likeness,created_at) VALUES (?,?,?,?,?,?)", (profile_id,payload.name,payload.language,payload.consent_voice,payload.consent_likeness,now)); await db.commit()
    return {"id":profile_id,"name":payload.name,"created_at":now}

@router.post("/profiles/{profile_id}/voice-reference")
async def upload_voice(profile_id: str, request: Request, file: UploadFile = File(...), transcript: str = ""):
    if not file.content_type or not file.content_type.startswith("audio/"): raise HTTPException(415,"Upload an audio file.")
    target=Path(request.app.state.data_dir)/"profiles"/profile_id; target.mkdir(parents=True,exist_ok=True)
    suffix=Path(file.filename or "reference.wav").suffix.lower() or ".wav"; dest=target/f"voice_reference{suffix}"
    content=await file.read()
    if len(content)>250*1024*1024: raise HTTPException(413,"Audio must be below 250 MB.")
    dest.write_bytes(content)
    async with aiosqlite.connect(request.app.state.db_path) as db:
        result=await db.execute("UPDATE profiles SET voice_reference_path=?,voice_transcript=? WHERE id=?",(str(dest),transcript,profile_id)); await db.commit()
        if result.rowcount==0: raise HTTPException(404,"Profile not found")
    return {"stored":True,"path":str(dest),"note":"Reference stored locally; preview needs a verified TTS adapter."}

@router.websocket("/ws/conversation")
async def conversation(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            body=await websocket.receive_json(); payload=MessageIn.model_validate(body)
            async for event in websocket.app.state.orchestrator.respond(payload.prompt,payload.history): await websocket.send_json(event)
    except WebSocketDisconnect: return
