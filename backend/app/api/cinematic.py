import io
import wave
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field
from fastapi import APIRouter, File, HTTPException, Request, Response, UploadFile

from app.api.workspace import database, profile_by_id

router = APIRouter(prefix="/profiles/{profile}/cinematic")


async def authorized(request, profile):
    if request.url.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise HTTPException(403, "The experimental Unreal renderer runs on the host computer.")
    async with database(request) as db:
        item = await profile_by_id(db, profile)
    if not item["consent_likeness"]:
        raise HTTPException(409, "Record likeness consent before starting the renderer.")
    return request.app.state.cinematic


@router.get("")
async def status(request: Request, profile: UUID):
    runtime = await authorized(request, profile)
    try:
        _, stages = runtime.stages(profile)
    except (ValueError, KeyError, TypeError, OSError) as exc:
        return {"configured": False, "detail": str(exc)}
    return {"configured": True, "stage": stages[0]["path"], "stages": stages}


@router.post("")
async def start(request: Request, profile: UUID, transport: Literal["jpeg", "webrtc"] = "jpeg", stage: str | None = None):
    runtime = await authorized(request, profile)
    try:
        origin = request.headers.get("origin", str(request.base_url).rstrip("/")) if transport == "webrtc" else None
        session, player_url = await runtime.start(profile, origin, stage)
        try:
            await authorized(request, profile)
        except HTTPException:
            await runtime.stop((str(profile), session))
            raise
        return {"session": session, "player_url": player_url}
    except (RuntimeError, ValueError, KeyError, TypeError, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc


Morph = Literal[
    "jawOpen", "mouthClose", "mouthFunnel", "mouthPucker", "mouthStretchLeft", "mouthStretchRight",
    "mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight", "browInnerUp",
    "browDownLeft", "browDownRight",
]


class StageSelection(BaseModel):
    stage: str = Field(min_length=1, max_length=256)


@router.put("/{session}/stage", status_code=204)
async def change_stage(request: Request, profile: UUID, session: UUID, body: StageSelection):
    runtime = await authorized(request, profile)
    try:
        await runtime.switch_stage((str(profile), str(session)), body.stage)
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except (RuntimeError, ValueError, KeyError, TypeError, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc


class CameraView(BaseModel):
    yaw: float = Field(default=0, ge=-180, le=180)
    pitch: float = Field(default=0, ge=-80, le=80)
    zoom: float = Field(default=1, ge=.5, le=3)
    pan_x: float = Field(default=0, ge=-1, le=1)
    pan_y: float = Field(default=0, ge=-1, le=1)


class StageLook(BaseModel):
    camera: CameraView | None = None
    wireframe: bool = False
    light: float = Field(default=1, ge=0, le=3)
    custom: dict[Annotated[str, Field(pattern=r"^AlterisCustomize_[A-Za-z0-9_]{1,48}$")],
                 Annotated[float, Field(ge=0, le=1)]] = Field(default_factory=dict, max_length=48)
    colors: dict[Literal["AlterisSkinTint", "AlterisEyeTint", "AlterisHairTint"],
                 Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]] = Field(default_factory=dict)


class ViewSample(BaseModel):
    jaw: float = Field(default=0, ge=0, le=1)
    include_image: bool = True
    look: StageLook | None = None
    morphs: dict[Morph, Annotated[float, Field(ge=0, le=1)]] = Field(default_factory=dict)
    hidden: list[Annotated[str, Field(min_length=1, max_length=128)]] = Field(default_factory=list, max_length=64)


@router.post("/{session}/frame")
async def frame(request: Request, profile: UUID, session: UUID, body: ViewSample):
    runtime = await authorized(request, profile)
    key = (str(profile), str(session))
    try:
        pixels = runtime.frame(key, body.jaw, body.include_image, body.morphs, body.hidden,
                               body.look.model_dump() if body.look else None)
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except (RuntimeError, OSError) as exc:
        await runtime.stop(key)
        raise HTTPException(503, str(exc)) from exc
    return Response(pixels, status_code=200 if pixels else 204, media_type="image/jpeg",
                    headers={"Cache-Control": "no-store"})


@router.get("/{session}/inspection")
async def inspection(request: Request, profile: UUID, session: UUID):
    runtime = await authorized(request, profile)
    try:
        return runtime.inspect((str(profile), str(session)))
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.get("/{session}/speech")
async def speech_ready(request: Request, profile: UUID, session: UUID):
    runtime = await authorized(request, profile)
    try:
        return {"ready": runtime.speech_ready((str(profile), str(session)))}
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.post("/{session}/speech", status_code=202)
async def send_speech(request: Request, profile: UUID, session: UUID, file: UploadFile = File(...)):
    runtime = await authorized(request, profile)
    try:
        audio = await file.read(16 * 1024 * 1024 + 1)
    finally:
        await file.close()
    if len(audio) > 16 * 1024 * 1024:
        raise HTTPException(413, "Speech exceeds the Unreal clip size limit.")
    try:
        with wave.open(io.BytesIO(audio), "rb") as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or not 0 < wav.getnframes() <= wav.getframerate() * 120:
                raise ValueError()
    except (ValueError, wave.Error, EOFError) as exc:
        raise HTTPException(422, "Send a mono 16-bit PCM WAV shorter than two minutes.") from exc
    try:
        return {"clip": runtime.queue_clip((str(profile), str(session)), audio)}
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except (RuntimeError, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/{session}/speech/{clip}")
async def speech_status(request: Request, profile: UUID, session: UUID, clip: UUID):
    runtime = await authorized(request, profile)
    try:
        return {"state": runtime.clip_status((str(profile), str(session)), str(clip))}
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc


@router.delete("/{session}/speech/{clip}", status_code=204)
async def cancel_speech(request: Request, profile: UUID, session: UUID, clip: UUID):
    runtime = await authorized(request, profile)
    try:
        runtime.clip_status((str(profile), str(session)), str(clip), cancel=True)
    except LookupError:
        pass


@router.delete("/{session}", status_code=204)
async def stop(request: Request, profile: UUID, session: UUID):
    await request.app.state.cinematic.stop((str(profile), str(session)))
