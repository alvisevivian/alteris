import asyncio
import json
import logging
import re
import tempfile
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import emoji

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from app.api.media import MAX_SIZE, media_dir
from app.api.workspace import database, now, profile_by_id, row, rows
from app.engines.animation.lipsync import analyze, executable
from app.engines.tts.catalog import CHATTERBOX_LANGUAGES, FOLDERS, installed
from app.engines.tts.tuning import Delivery, VoiceTuning

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/transcribe")
async def transcribe(request: Request, file: UploadFile = File(...)):
    with tempfile.TemporaryDirectory(dir=request.app.state.data_dir) as folder:
        source = Path(folder) / "recording"
        size = 0
        with source.open("wb") as target:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > min(MAX_SIZE, 25 * 1024 * 1024):
                    raise HTTPException(413, "Recordings must be below 25 MB.")
                target.write(chunk)
        try:
            async with request.app.state.transcription_slots:
                result = await asyncio.to_thread(request.app.state.stt.transcribe, source)
        except Exception as exc:
            logger.exception("Speech recognition failed")
            raise HTTPException(422, "Could not transcribe this recording. Check model readiness and microphone input.") from exc
    request.app.state.last_stt = result["latency_ms"]
    return result


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    transcript: str | None = Field(default=None, max_length=4000)
    tuning: VoiceTuning | None = None
    direction: str | None = Field(default=None, max_length=1000, pattern=r"\S")


async def reference(request, key):
    async with database(request) as db:
        profile = await profile_by_id(db, key)
        saved = await row(db, "SELECT voice_transcript FROM profiles WHERE id=?", (str(key),))
    if not profile["consent_voice"] or not profile["voice_media_id"]:
        raise HTTPException(409, "Record voice consent and select a prepared voice reference first.")
    folder = media_dir(request.app, str(key), profile["voice_media_id"])
    if not (folder / "reference.wav").is_file():
        raise HTTPException(409, "The selected voice reference is unavailable.")
    return profile, folder, saved["voice_transcript"] or ""


def normalize_speech(text, language):
    lang = language.split("-")[0]
    if lang in emoji.LANGUAGES:
        emoji.config.load_language(lang)

    def name(_, data):
        label = data.get(lang) or data.get("en")
        return " " + label.strip(":").replace("_", " ") + " " if label else " "

    normalized = " ".join(emoji.replace_emoji(text, replace=name).split())
    return re.sub(r"\s+([,.!?;:])", r"\1", normalized)


async def synthesize(request, text, source, transcript, language, output, tuning=None, direction=None):
    text = normalize_speech(text, language)
    if not text:
        raise HTTPException(422, "Enter text or a supported emoji to speak.")
    try:
        await asyncio.wait_for(request.app.state.voice_slots.acquire(), timeout=120)
    except TimeoutError as exc:
        raise HTTPException(503, "Voice generation is busy. Try again shortly.") from exc
    state = request.app.state

    def generate():
        engine = state.tts
        if direction and source is not None:
            if not (tuning and tuning.model == "chatterbox" and state.chatterbox.can_convert()
                    and installed(state.models_dir, "design-1.7b")):
                raise HTTPException(409, "Install VoiceDesign and Chatterbox voice conversion to direct a cloned voice.")
            state.chatterbox.unload()
            with tempfile.TemporaryDirectory(dir=state.data_dir) as folder:
                original = Path(folder) / "directed.wav"
                design_settings = tuning.model_copy(update={"speed": 1, "pitch": 0, "volume_db": 0, "max_pause_ms": 0})
                try:
                    first = engine.synthesize(text, None, "", language, original, design_settings, direction)
                finally:
                    engine.unload()
                second = state.chatterbox.convert(original, source, output, tuning)
            latency = first["latency_ms"] + second["latency_ms"]
            return {**second, "latency_ms": latency, "real_time_factor": round(latency / 1000 / second["audio_seconds"], 3),
                    "peak_vram_mb": max(first.get("peak_vram_mb", 0), second.get("peak_vram_mb", 0)),
                    "model": "chatterbox-directed"}
        if not direction and tuning and tuning.model == "chatterbox":
            state.tts.unload()
            engine = state.chatterbox
        elif chatterbox := getattr(state, "chatterbox", None):
            chatterbox.unload()
        return engine.synthesize(text, source, transcript, language, output, tuning, direction)

    try:
        if not direction and tuning and tuning.model == "chatterbox" and language.split("-")[0] not in CHATTERBOX_LANGUAGES:
            raise HTTPException(422, "Chatterbox does not support the selected profile language.")
        task = asyncio.create_task(asyncio.to_thread(generate))
        try:
            metrics = await asyncio.shield(task)
        except asyncio.CancelledError:
            try:
                await asyncio.shield(task)
            finally:
                output.unlink(missing_ok=True)
            raise
        request.app.state.last_tts = metrics
    except HTTPException:
        raise
    except Exception as exc:
        output.unlink(missing_ok=True)
        logger.exception("Voice generation failed")
        raise HTTPException(503, "Voice generation failed. Check local model readiness and the application logs.") from exc
    finally:
        request.app.state.voice_slots.release()
    return metrics


@router.post("/profiles/{key}/voice-preview")
async def preview(request: Request, key: UUID, body: Speech):
    profile, folder, transcript = await reference(request, key)
    transcript = body.transcript if body.transcript is not None else transcript
    temporary = folder / f"{uuid4()}.wav"
    metrics = await synthesize(request, body.text, folder / "reference.wav", transcript, profile["language"], temporary, body.tuning)
    try:
        async with database(request) as db:
            await db.execute("BEGIN IMMEDIATE")
            current = await profile_by_id(db, key)
            if not current["consent_voice"] or current["voice_media_id"] != profile["voice_media_id"]:
                raise HTTPException(409, "The selected reference changed during generation.")
            await db.execute("DELETE FROM voice_styles WHERE profile_id=? AND media_id=?", (str(key), profile["voice_media_id"]))
            temporary.replace(folder / "voice-preview.wav")
            await db.execute("UPDATE profiles SET voice_transcript=?,voice_approved=0,voice_approved_at=NULL,voice_preview_at=? WHERE id=?",
                             (transcript, now(), str(key)))
            await db.commit()
    finally:
        temporary.unlink(missing_ok=True)
    return {"media_id": profile["voice_media_id"], "previewed_at": now(), **metrics}


class VoiceApproval(BaseModel):
    delivery: Delivery | None = None


@router.get("/profiles/{key}/voice-styles")
async def styles(request: Request, key: UUID):
    async with database(request) as db:
        profile = await profile_by_id(db, key)
        if not profile["consent_voice"]:
            return []
        return await rows(db, "SELECT delivery,media_id FROM voice_styles WHERE profile_id=? ORDER BY delivery", (str(key),))


@router.post("/profiles/{key}/voice-approval")
async def approve(request: Request, key: UUID, body: VoiceApproval | None = None):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        profile = await profile_by_id(db, key)
        asset = profile["voice_media_id"]
        if not profile["consent_voice"] or not asset or not profile["voice_preview_at"] or not (media_dir(request.app, str(key), asset) / "voice-preview.wav").is_file():
            raise HTTPException(409, "Generate a voice preview before approving it.")
        if body and body.delivery:
            await db.execute("""INSERT OR REPLACE INTO voice_styles(profile_id,delivery,media_id,transcript,approved_at)
                VALUES (?,?,?,?,?)""", (str(key), body.delivery, asset, profile["voice_transcript"] or "", now()))
        await db.execute("UPDATE profiles SET voice_approved=1,voice_approved_at=? WHERE id=?", (now(), str(key)))
        await db.commit()
        return await profile_by_id(db, key)


@router.post("/profiles/{key}/speech")
async def speech(request: Request, key: UUID, body: Speech):
    profile, folder, transcript = await reference(request, key)
    if not profile["voice_approved"]:
        raise HTTPException(409, "Approve the generated voice preview before using it in conversation.")
    style = None
    if body.tuning and body.tuning.delivery:
        async with database(request) as db:
            style = await row(db, "SELECT * FROM voice_styles WHERE profile_id=? AND delivery=?",
                              (str(key), body.tuning.delivery), missing="Approve a reference for this delivery first.")
        folder = media_dir(request.app, str(key), style["media_id"])
        transcript = style["transcript"]
    output = request.app.state.data_dir / f"speech-{uuid4()}.wav"
    metrics = await synthesize(request, body.text, folder / 'reference.wav', transcript, profile['language'], output, body.tuning, body.direction)
    try:
        async with database(request) as db:
            current = await profile_by_id(db, key)
            if style:
                latest = await row(db, "SELECT * FROM voice_styles WHERE profile_id=? AND delivery=?",
                                   (str(key), style["delivery"]))
                if latest != style:
                    raise HTTPException(409, "The expressive reference changed during generation.")
        if (not current['consent_voice'] or not current['voice_approved'] or
                current['voice_media_id'] != profile['voice_media_id'] or
                current['voice_approved_at'] != profile['voice_approved_at']):
            raise HTTPException(409, 'The approved profile voice changed during generation. Try again.')
    except BaseException:
        output.unlink(missing_ok=True)
        raise
    return audio_response(output, metrics)

def audio_response(output, metrics):
    return FileResponse(output, media_type="audio/wav",
                        headers={"Cache-Control": "no-store", "X-Alteris-Audio-Metrics": json.dumps(metrics)},
                        background=BackgroundTask(output.unlink, missing_ok=True))


@router.get("/voice-models")
async def voice_models(request: Request):
    return {**{key: installed(request.app.state.models_dir, key) for key in FOLDERS},
            "chatterbox": request.app.state.chatterbox.installed()}


@router.get("/voice-conversion/readiness")
async def conversion_readiness(request: Request):
    state = request.app.state
    return {"ready": state.chatterbox.can_convert() and installed(state.models_dir, "design-1.7b")}


class DesignedSpeech(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    direction: str = Field(min_length=1, max_length=1000, pattern=r"\S")
    language: Literal["en", "it", "fr", "de", "es", "pt", "zh", "ja", "ko", "ru"] = "en"
    tuning: VoiceTuning = Field(default_factory=VoiceTuning)


@router.post("/voice-design/speech")
async def design(request: Request, body: DesignedSpeech):
    output = request.app.state.data_dir / f"speech-{uuid4()}.wav"
    metrics = await synthesize(request, body.text, None, "", body.language, output, body.tuning, body.direction)
    return audio_response(output, metrics)


@router.post("/lip-sync")
async def lip_sync(request: Request, file: UploadFile = File(...), language: str = "en"):
    tool = executable(request.app.state.data_dir)
    if not tool.is_file():
        raise HTTPException(503, "The optional local lip-sync analyzer is not installed.")
    with tempfile.TemporaryDirectory(dir=request.app.state.data_dir) as folder:
        source = Path(folder) / "speech.wav"
        size = 0
        with source.open("wb") as target:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > 25 * 1024 * 1024:
                    raise HTTPException(413, "The audio clip exceeds 25 MB.")
                target.write(chunk)
        try:
            async with request.app.state.lip_sync_slots:
                return {"cues": await analyze(tool, source, language.split("-")[0])}
        except (OSError, ValueError, RuntimeError, TimeoutError) as exc:
            logger.warning("Lip-sync analysis failed: %s", exc)
            raise HTTPException(503, "The local lip-sync analyzer could not process this audio.") from exc
        finally:
            await file.close()
