import asyncio
import json
import logging
import shutil
import threading
from contextlib import suppress
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.api.workspace import database, now, profile_by_id, row, rows
from app.engines.media import prepare

router = APIRouter()
logger = logging.getLogger(__name__)
MAX_SIZE = 250 * 1024 * 1024
FORMATS = {
    "audio": {".wav", ".mp3", ".m4a", ".flac", ".aac", ".ogg", ".oga", ".opus"},
    "video": {".mp4", ".mov", ".webm", ".avi", ".mkv"},
    "image": {".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp"},
}
ASSETS = {"frame.jpg": "image/jpeg", "frame-2.jpg": "image/jpeg", "frame-3.jpg": "image/jpeg",
          "reference.wav": "audio/wav", "voice-preview.wav": "audio/wav"}


def profile_dir(app, key):
    return app.state.data_dir / "studio-media" / key


def media_dir(app, key, job):
    return profile_dir(app, key) / job


def public(item):
    return {**item, "details": json.loads(item["details"])}


async def clear_profile_media(app, key):
    jobs = [job for (profile, _), job in app.state.media_jobs.items() if profile == key]
    for _, stop in jobs:
        stop.set()
    if jobs:
        await asyncio.gather(*(task for task, _ in jobs), return_exceptions=True)
    target = profile_dir(app, key)
    if target.exists():
        await asyncio.to_thread(shutil.rmtree, target)


async def update(request, job, **fields):
    async with database(request) as db:
        await db.execute(f"UPDATE media SET {','.join(k+'=?' for k in fields)} WHERE id=?",
                         (*fields.values(), job))
        await db.commit()


async def process(request, key, job, kind, stop):
    directory = media_dir(request.app, key, job)
    loop = asyncio.get_running_loop()

    def stage(value):
        if stop.is_set():
            raise InterruptedError()
        asyncio.run_coroutine_threadsafe(update(request, job, stage=value), loop).result()

    try:
        async with request.app.state.media_slots:
            if stop.is_set():
                raise InterruptedError()
            await update(request, job, started=now(), stage="probing")
            details = await asyncio.to_thread(prepare, directory / "source", directory, kind, stage,
                                              stop, request.app.state.stt, request.app.state.avatar)
            if stop.is_set():
                raise InterruptedError()
            await update(request, job, stage="ready", details=json.dumps(details), ended=now())
    except InterruptedError:
        await update(request, job, stage="cancelled", ended=now())
    except Exception as exc:
        logger.exception("Media preparation failed for %s", job)
        message = str(exc) if isinstance(exc, ValueError) else "Could not decode or prepare this file. Check its format and try again."
        await update(request, job, stage="failed", error=message, ended=now())
    finally:
        request.app.state.media_jobs.pop((key, job), None)


def launch(request, key, job, kind):
    stop = threading.Event()
    task = asyncio.create_task(process(request, key, job, kind, stop))
    request.app.state.media_jobs[(key, job)] = (task, stop)


async def find_media(db, key, job):
    return await row(db, "SELECT * FROM media WHERE profile_id=? AND id=?", (key, job), "Media not found.")


@router.get("/profiles/{profile}/media")
async def media_list(request: Request, profile: UUID):
    async with database(request) as db:
        await profile_by_id(db, profile)
        return [public(item) for item in await rows(db, "SELECT * FROM media WHERE profile_id=? ORDER BY submitted DESC", (str(profile),))]


@router.post("/profiles/{profile}/media", status_code=202)
async def upload_media(request: Request, profile: UUID, file: UploadFile = File(...)):
    filename = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    extension = Path(filename).suffix.lower()
    kind = next((name for name, extensions in FORMATS.items() if extension in extensions), None)
    if not kind:
        raise HTTPException(415, "Choose a supported audio, image or video file.")
    key, job = str(profile), str(uuid4())
    async with database(request) as db:
        await profile_by_id(db, key)
    directory = media_dir(request.app, key, job)
    directory.mkdir(parents=True)
    accepted = False
    try:
        size = 0
        with (directory / "source").open("xb") as destination:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_SIZE:
                    raise HTTPException(413, "Each file must be 250 MB or smaller.")
                destination.write(chunk)
        if not size:
            raise HTTPException(422, "This file is empty.")
        async with database(request) as db:
            await db.execute("BEGIN IMMEDIATE")
            await profile_by_id(db, key)
            await db.execute("""INSERT INTO media (id,profile_id,kind,filename,stage,bytes,submitted)
                             VALUES (?,?,?,?,'queued',?,?)""", (job, key, kind, filename[:240], size, now()))
            await db.commit()
            item = await find_media(db, key, job)
        launch(request, key, job, kind)
        accepted = True
        return public(item)
    finally:
        await file.close()
        if not accepted:
            with suppress(FileNotFoundError):
                shutil.rmtree(directory)


@router.post("/profiles/{profile}/media/{asset}/cancel", status_code=204)
async def cancel_media(request: Request, profile: UUID, asset: UUID):
    current = request.app.state.media_jobs.get((str(profile), str(asset)))
    if not current:
        raise HTTPException(409, "This job is no longer active.")
    current[1].set()


@router.post("/profiles/{profile}/media/{asset}/retry", status_code=202)
async def retry_media(request: Request, profile: UUID, asset: UUID):
    key, job = str(profile), str(asset)
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        item = await find_media(db, key, job)
        if item["stage"] not in {"cancelled", "failed"}:
            raise HTTPException(409, "Only cancelled or failed jobs can be retried.")
        await db.execute("UPDATE media SET stage='queued', started=NULL, ended=NULL, details='{}', error=NULL WHERE id=?", (job,))
        await db.commit()
    launch(request, key, job, item["kind"])
    return {"id": job}


@router.get("/profiles/{profile}/media/{asset}/{name}")
async def view_media(request: Request, profile: UUID, asset: UUID, name: str):
    key, job = str(profile), str(asset)
    if name not in ASSETS:
        raise HTTPException(404, "Preview not found.")
    async with database(request) as db:
        item = await find_media(db, key, job)
    path = media_dir(request.app, key, job) / name
    if item["stage"] != "ready" or not path.is_file():
        raise HTTPException(404, "Preview not found.")
    return FileResponse(path, media_type=ASSETS[name], headers={"Cache-Control": "private, no-store"})


class Selection(BaseModel):
    purpose: str
    frame: str = "frame.jpg"


@router.put("/profiles/{profile}/media/{asset}/selection")
async def select_media(request: Request, profile: UUID, asset: UUID, body: Selection):
    key, job = str(profile), str(asset)
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        owner = await profile_by_id(db, key)
        item = public(await find_media(db, key, job))
        if item["stage"] != "ready":
            raise HTTPException(409, "Wait until processing finishes.")
        if body.purpose == "voice" and owner["consent_voice"] and item["details"].get("audio"):
            await db.execute("""UPDATE profiles SET voice_media_id=?,voice_reference_path=?,voice_transcript=?,
                             voice_approved=0,voice_approved_at=NULL,voice_preview_at=NULL WHERE id=?""",
                             (job, str(media_dir(request.app,key,job) / "reference.wav"),
                              item["details"]["audio"].get("transcript"), key))
        elif body.purpose in {"picture", "face"} and body.frame in item["details"].get("frames", []):
            selection = f"{job}/{body.frame}"
            if body.purpose == "picture":
                await db.execute("UPDATE profiles SET avatar_media_id=? WHERE id=?", (selection, key))
            elif owner["consent_likeness"]:
                await db.execute("UPDATE profiles SET face_media_id=?,face_approved=0,face_approved_at=NULL,avatar_mesh_id=NULL WHERE id=?", (selection, key))
            else:
                raise HTTPException(422, "Record likeness consent before selecting a face reference.")
        else:
            raise HTTPException(422, "Select a compatible reference and record consent where required.")
        await db.commit()
        return await profile_by_id(db, key)
