import json
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import aiosqlite
import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.core.config import settings as environment
from app.engines.llm.ollama import OllamaEngine, is_cloud

router = APIRouter()
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
PROFILE_COLUMNS = """id,name,language,description,personality,instructions,consent_voice,consent_likeness,
    voice_approved,face_approved,created_at,avatar_media_id,voice_media_id,face_media_id,
    voice_consent_at,face_consent_at,voice_approved_at,voice_preview_at,avatar_mesh_id,face_approved_at,voice_transcript"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


@asynccontextmanager
async def database(request: Request):
    async with aiosqlite.connect(request.app.state.db_path) as db:
        db.row_factory = aiosqlite.Row
        yield db


async def row(db, statement, params=(), missing="Record not found."):
    result = await (await db.execute(statement, params)).fetchone()
    if result is None:
        raise HTTPException(404, missing)
    return dict(result)


async def rows(db, statement, params=()):
    return [dict(item) for item in await (await db.execute(statement, params)).fetchall()]


class Profile(BaseModel):
    name: Name
    language: str = Field(default="en", pattern=r"^[a-z]{2,3}(-[A-Z]{2})?$")
    description: str = Field(default="", max_length=1200)
    personality: str = Field(default="", max_length=4000)
    instructions: str = Field(default="", max_length=8000)
    consent_voice: bool = False
    consent_likeness: bool = False


ExperienceMode = Literal['text', 'voice', 'performance', 'cinematic', 'unreal']


class Preferences(BaseModel):
    theme: Literal["dark", "light", "system"] = "system"
    reduced_motion: bool = False
    mode: ExperienceMode = 'text'
    model: str = Field(default=environment.ollama_model, min_length=1, max_length=150)
    ollama_url: str = Field(default=environment.ollama_url, max_length=160, validate_default=True)
    keep_alive_minutes: int = Field(default=5, ge=0, le=60)
    temperature: float = Field(default=0.7, ge=0, le=2)
    context_length: int = Field(default=8192, ge=1024, le=131072)
    max_tokens: int = Field(default=1024, ge=64, le=8192)
    instructions: str = Field(default="", max_length=8000)
    speech_speed: float = Field(default=1, ge=0.5, le=2)
    output_volume: float = Field(default=1, ge=0, le=1)
    expression_intensity: float = Field(default=0.5, ge=0, le=1)
    avatar_fps: Literal[0, 24, 30, 60] = 0
    avatar_resolution: Literal[0, 360, 720, 1080] = 0
    head_motion: bool = True
    eye_motion: bool = True
    blinking: bool = True
    avatar_brightness: float = Field(default=1, ge=.65, le=1.35)
    output_device: str = Field(default='', max_length=256)
    noise_reduction: bool = True
    microphone: str = Field(default="", max_length=256)
    camera: str = Field(default="", max_length=256)
    allow_auto_send: bool = False
    automatic_speech_detection: bool = False

    @field_validator('model')
    @classmethod
    def local_model(cls, name):
        if is_cloud(name):
            raise ValueError('Select a local model. Cloud inference is disabled in Alteris.')
        return name

    @field_validator('ollama_url')
    @classmethod
    def loopback_endpoint(cls, value):
        try:
            address = urlsplit(value.strip())
            port = address.port
        except ValueError as exc:
            raise ValueError('Enter an Ollama URL on this computer.') from exc
        if (address.scheme not in {'http', 'https'} or address.hostname not in {'localhost', '127.0.0.1', '::1'}
                or address.username or address.password or address.path not in {'', '/'} or address.query or address.fragment or port == 0):
            raise ValueError('Use a loopback Ollama URL, for example http://127.0.0.1:11434.')
        return value.strip().rstrip('/')


@router.get("/settings")
async def get_settings(request: Request):
    async with database(request) as db:
        saved = await (await db.execute("SELECT body FROM preferences WHERE id=1")).fetchone()
    return Preferences.model_validate_json(saved["body"]) if saved else Preferences()


@router.put("/settings")
async def put_settings(request: Request, body: Preferences):
    async with database(request) as db:
        await db.execute('BEGIN IMMEDIATE')
        if getattr(request.state, 'shared_remote', False):
            saved = await (await db.execute('SELECT body FROM preferences WHERE id=1')).fetchone()
            current = Preferences.model_validate_json(saved['body']) if saved else Preferences()
            if body.ollama_url != current.ollama_url:
                raise HTTPException(403, 'The Ollama endpoint can only be changed on the host computer.')
        await db.execute("INSERT INTO preferences VALUES (1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
                         (body.model_dump_json(),))
        await db.commit()
    return body


class ModeUpdate(BaseModel):
    mode: ExperienceMode


@router.patch('/settings/mode')
async def update_mode(request: Request, body: ModeUpdate) -> Preferences:
    async with database(request) as db:
        await db.execute('BEGIN IMMEDIATE')
        saved = await (await db.execute('SELECT body FROM preferences WHERE id=1')).fetchone()
        current = Preferences.model_validate_json(saved['body']) if saved else Preferences()
        updated = current.model_copy(update={'mode': body.mode})
        await db.execute('INSERT INTO preferences VALUES (1,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body',
                         (updated.model_dump_json(),))
        await db.commit()
    return updated


@router.delete('/settings')
async def reset_settings(request: Request):
    async with database(request) as db:
        await db.execute('DELETE FROM preferences WHERE id=1')
        await db.commit()
    return Preferences()


@router.get("/profiles")
async def profile_list(request: Request):
    async with database(request) as db:
        return await rows(db, f"SELECT {PROFILE_COLUMNS} FROM profiles ORDER BY created_at DESC")


async def profile_by_id(db, key):
    return await row(db, f"SELECT {PROFILE_COLUMNS} FROM profiles WHERE id=?", (str(key),), "Profile not found.")


async def insert_profile(db, body: Profile):
    key, stamp = str(uuid4()), now()
    data = body.model_dump()
    data.update(id=key, created_at=stamp, voice_consent_at=stamp if body.consent_voice else None,
                face_consent_at=stamp if body.consent_likeness else None)
    await db.execute(f"INSERT INTO profiles ({','.join(data)}) VALUES ({','.join('?' for _ in data)})",
                     tuple(data.values()))
    await db.commit()
    return await profile_by_id(db, key)


@router.post("/profiles", status_code=201)
async def profile_create(request: Request, body: Profile):
    async with database(request) as db:
        return await insert_profile(db, body)


@router.put("/profiles/{key}")
async def profile_update(request: Request, key: UUID, body: Profile):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        old = await profile_by_id(db, key)
        data = body.model_dump()
        data["voice_consent_at"] = (old["voice_consent_at"] or now()) if body.consent_voice else None
        data["face_consent_at"] = (old["face_consent_at"] or now()) if body.consent_likeness else None
        if not body.consent_voice:
            data.update(voice_approved=0, voice_approved_at=None, voice_preview_at=None)
            await db.execute("DELETE FROM voice_styles WHERE profile_id=?", (str(key),))
        if not body.consent_likeness:
            data.update(face_approved=0, face_approved_at=None)
        await db.execute(f"UPDATE profiles SET {','.join(k+'=?' for k in data)} WHERE id=?",
                         (*data.values(), str(key)))
        await db.commit()
        result = await profile_by_id(db, key)
    if not body.consent_likeness:
        await request.app.state.scans.cancel(str(key))
        runtime = request.app.state.cinematic
        if runtime.session and runtime.session[0] == str(key):
            await runtime.stop(runtime.session)
    return result


@router.post("/profiles/{key}/duplicate", status_code=201)
async def profile_duplicate(request: Request, key: UUID):
    async with database(request) as db:
        old = await profile_by_id(db, key)
        return await insert_profile(db, Profile(name=(old["name"][:93] + " (copy)"),
            language=old["language"], description=old["description"], personality=old["personality"],
            instructions=old["instructions"]))


@router.delete("/profiles/{key}", status_code=204)
async def profile_delete(request: Request, key: UUID):
    from app.api.media import clear_profile_media

    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        await profile_by_id(db, key)
        await db.execute("DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE profile_id=?)", (str(key),))
        await db.execute("DELETE FROM conversations WHERE profile_id=?", (str(key),))
        await db.execute("DELETE FROM media WHERE profile_id=?", (str(key),))
        await db.execute("DELETE FROM voice_styles WHERE profile_id=?", (str(key),))
        await db.execute("DELETE FROM profiles WHERE id=?", (str(key),))
        await db.commit()
    await request.app.state.scans.cancel(str(key))
    runtime = request.app.state.cinematic
    if runtime.session and runtime.session[0] == str(key):
        await runtime.stop(runtime.session)
    await clear_profile_media(request.app, str(key))


class ThreadCreate(BaseModel):
    title: Name = "New conversation"


class MessageIn(BaseModel):
    prompt: str = Field(default="", max_length=20000)
    regenerate: bool = False
    auto_delivery: bool = False
    model: str | None = Field(default=None, min_length=1, max_length=150)


@router.get("/profiles/{key}/conversations")
async def threads(request: Request, key: UUID):
    async with database(request) as db:
        await profile_by_id(db, key)
        return await rows(db, "SELECT id,title,created_at FROM conversations WHERE profile_id=? ORDER BY created_at DESC", (str(key),))


@router.post("/profiles/{key}/conversations", status_code=201)
async def thread_create(request: Request, key: UUID, body: ThreadCreate):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        await profile_by_id(db, key)
        thread = {"id": str(uuid4()), "title": body.title, "created_at": now()}
        await db.execute("INSERT INTO conversations VALUES (?,?,?,?)", (thread["id"], str(key), thread["title"], thread["created_at"]))
        await db.commit()
        return thread


@router.get("/conversations/{key}/messages")
async def thread_messages(request: Request, key: UUID):
    async with database(request) as db:
        await row(db, "SELECT id FROM conversations WHERE id=?", (str(key),), "Conversation not found.")
        return await rows(db, "SELECT id,role,content,created_at FROM messages WHERE conversation_id=? ORDER BY rowid", (str(key),))


@router.delete("/conversations/{key}", status_code=204)
async def thread_delete(request: Request, key: UUID):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        await row(db, "SELECT id FROM conversations WHERE id=?", (str(key),), "Conversation not found.")
        await db.execute("DELETE FROM messages WHERE conversation_id=?", (str(key),))
        await db.execute("DELETE FROM conversations WHERE id=?", (str(key),))
        await db.commit()


DELIVERY_TAG = re.compile(r"^\[\[delivery:([a-z]+)\]\]\s*")


@router.post("/conversations/{key}/stream")
async def thread_stream(request: Request, key: UUID, body: MessageIn):
    ident = str(key)
    if not body.regenerate and not body.prompt.strip():
        raise HTTPException(422, "Enter a message.")
    async with database(request) as db:
        thread = await row(db, "SELECT * FROM conversations WHERE id=?", (ident,), "Conversation not found.")
        profile = await profile_by_id(db, thread["profile_id"])
    config = await get_settings(request)
    selected_model = body.model or config.model
    if body.model is not None:
        try:
            installed = await OllamaEngine(config.ollama_url, selected_model).models()
        except httpx.HTTPError as error:
            raise HTTPException(503, 'Ollama is unreachable.') from error
        if not any(item['name'] == selected_model and ('capabilities' not in item or 'completion' in item['capabilities'])
                   for item in installed):
            raise HTTPException(422, 'Select an installed local conversation model.')

    async def generate() -> AsyncIterator[str]:
        import asyncio

        def event(kind, **payload):
            return json.dumps({"type": kind, **payload}, ensure_ascii=False) + "\n"

        active = request.app.state.active_conversations
        if ident in active:
            yield event("error", message="A response is already streaming for this conversation.")
            return
        active.add(ident)
        started = asyncio.get_running_loop().time()
        try:
            async with database(request) as db:
                await db.execute("BEGIN IMMEDIATE")
                await row(db, "SELECT id FROM conversations WHERE id=?", (ident,), "Conversation not found.")
                deliveries = []
                if body.auto_delivery and profile["consent_voice"] and profile["voice_approved"]:
                    styles = await rows(db, "SELECT delivery FROM voice_styles WHERE profile_id=?", (profile["id"],))
                    deliveries = [style["delivery"] for style in styles]
                history = await rows(db, """SELECT id,role,content FROM (
                    SELECT rowid AS position,id,role,content FROM messages WHERE conversation_id=?
                    ORDER BY rowid DESC LIMIT 200) ORDER BY position""", (ident,))
                if body.regenerate:
                    if history and history[-1]["role"] == "assistant":
                        history.pop()
                    if not history or history[-1]["role"] != "user":
                        yield event("error", message="There is no response to regenerate.")
                        return
                else:
                    prompt = body.prompt.strip()
                    await db.execute("INSERT INTO messages VALUES (?,?,?,?,?)", (str(uuid4()), ident, "user", prompt, now()))
                    if not history:
                        await db.execute("UPDATE conversations SET title=? WHERE id=? AND title='New conversation'", (prompt[:80], ident))
                    history.append({"role": "user", "content": prompt})
                await db.commit()
            system = "\n\n".join(filter(None, ["You are Alteris, a helpful conversational AI assistant. Answer naturally and clearly, follow the user’s instructions, and be concise when speaking.", config.instructions, f"Preferred response language (language code): {profile['language']}.",
                                                profile["personality"], profile["instructions"]]))
            if deliveries:
                system += (
                    "\n\nFor this spoken reply, choose a delivery matching the context: "
                    + ", ".join(sorted(deliveries)) +
                    ". Put [[delivery:NAME]] before your response, replacing NAME with the exact chosen delivery."
                    " Then answer the user normally."
                )
            messages = [{"role": "system", "content": system}]
            remaining = config.context_length * 3
            selected = []
            for item in reversed(history):
                if selected and len(item["content"]) > remaining:
                    break
                selected.append({"role": item["role"], "content": item["content"]})
                remaining -= len(item["content"])
            messages.extend(reversed(selected))
            full = ""
            metrics = {}
            prefix = "" if deliveries else None
            engine = OllamaEngine(config.ollama_url, selected_model)
            async for data in engine.chat(messages, {"temperature": config.temperature, "num_ctx": config.context_length,
                                                       "num_predict": config.max_tokens}, config.keep_alive_minutes):
                token = data.get("message", {}).get("content", "")
                if token:
                    if prefix is not None:
                        prefix += token
                        probe = prefix.lstrip()
                        is_partial = not probe or "[[delivery:".startswith(probe) or (
                            probe.startswith("[[delivery:") and "]]" not in probe
                        )
                        if is_partial and len(prefix) < 64 and not data.get("done"):
                            continue
                        match = DELIVERY_TAG.match(probe)
                        token = prefix
                        if match:
                            if match[1] in deliveries:
                                yield event("delivery", delivery=match[1])
                            token = probe[match.end():]
                        prefix = None
                    if token:
                        if not full:
                            metrics["first_token_ms"] = round((asyncio.get_running_loop().time() - started) * 1000)
                        full += token
                        yield event("token", text=token)
                if data.get("done") and data.get("eval_duration") and data.get("eval_count"):
                    metrics["tokens_per_second"] = round(data["eval_count"] * 1e9 / data["eval_duration"], 2)
            if prefix and prefix.strip():
                full += prefix
                yield event("token", text=prefix)
            if not full.strip():
                yield event("error", message="Ollama returned an empty response. Try a higher output limit or another model.")
                return
            async with database(request) as db:
                await db.execute("BEGIN IMMEDIATE")
                await row(db, "SELECT id FROM conversations WHERE id=?", (ident,), "Conversation not found.")
                if body.regenerate:
                    await db.execute("""DELETE FROM messages WHERE id=(
                        SELECT id FROM messages WHERE conversation_id=? ORDER BY rowid DESC LIMIT 1
                        ) AND role='assistant'""", (ident,))
                await db.execute("INSERT INTO messages VALUES (?,?,?,?,?)", (str(uuid4()), ident, "assistant", full, now()))
                await db.commit()
            metrics["response_ms"] = round((asyncio.get_running_loop().time() - started) * 1000)
            request.app.state.last_inference = metrics
            yield event("complete", **metrics)
        except Exception as exc:
            import logging

            logging.getLogger(__name__).exception("Conversation failed")
            message = exc.detail if isinstance(exc, HTTPException) else (
                str(exc) if isinstance(exc, ValueError) else 'Ollama could not complete the response. Check model and service readiness.')
            yield event('error', message=message)
        finally:
            active.discard(ident)

    return StreamingResponse(generate(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
