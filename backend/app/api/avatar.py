import asyncio
import json
import logging
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from fastapi import APIRouter, HTTPException, Request

from app.api.media import ASSETS, find_media, media_dir, profile_dir
from app.api.workspace import database, now, profile_by_id

router = APIRouter()
logger = logging.getLogger(__name__)


@router.post("/profiles/{key}/avatar")
async def reconstruct(request: Request, key: UUID):
    async with database(request) as db:
        profile = await profile_by_id(db, key)
        selection = profile["face_media_id"]
        if not profile["consent_likeness"] or not selection:
            raise HTTPException(409, "Record likeness consent and select a face reference first.")
        job, image = selection.split("/", 1)
        await find_media(db, str(key), job)
    if not ASSETS.get(image, "").startswith("image/"):
        raise HTTPException(409, "The selected reference cannot be reconstructed.")
    source = media_dir(request.app, str(key), job) / image
    try:
        async with request.app.state.reconstruction_slots:
            mesh = await asyncio.to_thread(request.app.state.avatar.reconstruct, source)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("Avatar reconstruction failed")
        raise HTTPException(503, "The local facial reconstruction engine could not run.") from exc
    directory = profile_dir(request.app, str(key))
    generation = str(uuid4())
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        current = await profile_by_id(db, key)
        if not current["consent_likeness"] or current["face_media_id"] != selection:
            raise HTTPException(409, "The selected face reference changed during reconstruction.")
        target = directory / f"avatar-{generation}.json"
        try:
            target.write_text(json.dumps({**mesh, "texture": selection}), encoding="utf-8")
            await db.execute("UPDATE profiles SET avatar_mesh_id=?,face_approved=0,face_approved_at=NULL WHERE id=?",
                             (generation, str(key)))
            await db.commit()
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        return await profile_by_id(db, key)


@router.get("/profiles/{key}/avatar")
async def avatar(request: Request, key: UUID):
    async with database(request) as db:
        profile = await profile_by_id(db, key)
        if not profile["consent_likeness"] or not profile["avatar_mesh_id"]:
            raise HTTPException(404, "No reconstructed avatar exists for this profile.")
        path = profile_dir(request.app, str(key)) / f"avatar-{profile['avatar_mesh_id']}.json"
        if not path.is_file():
            raise HTTPException(404, "The reconstructed avatar asset is missing.")
        return json.loads(path.read_text(encoding="utf-8"))


@router.post("/profiles/{key}/avatar-approval")
async def approve(request: Request, key: UUID):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        profile = await profile_by_id(db, key)
        asset = profile["avatar_mesh_id"]
        if not profile["consent_likeness"] or not asset or not (profile_dir(request.app, str(key)) / f"avatar-{asset}.json").is_file():
            raise HTTPException(409, "Reconstruct an avatar before approving it.")
        await db.execute("UPDATE profiles SET face_approved=1,face_approved_at=? WHERE id=?", (now(), str(key)))
        await db.commit()
        return await profile_by_id(db, key)

@router.get("/profiles/{key}/face-assets")
async def face_assets(request: Request, key: UUID):
    async with database(request) as db:
        profile = await profile_by_id(db, key)
        if not profile["consent_likeness"]:
            return []
        directory = profile_dir(request.app, str(key))
        assets = []
        for path in directory.glob("avatar-*.json"):
            asset = path.stem.removeprefix("avatar-")
            assets.append({"id": asset, "created_ms": path.stat().st_mtime_ns // 1_000_000})
        return sorted(assets, key=lambda item: item["created_ms"], reverse=True)


@router.put("/profiles/{key}/face-assets/{asset}")
async def select_face_asset(request: Request, key: UUID, asset: UUID):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        profile = await profile_by_id(db, key)
        path = profile_dir(request.app, str(key)) / f"avatar-{asset}.json"
        if not profile["consent_likeness"] or not path.is_file():
            raise HTTPException(404, "This face asset is unavailable.")
        texture = json.loads(path.read_text(encoding="utf-8"))["texture"]
        if not (path.parent / texture).is_file():
            raise HTTPException(409, "The reference texture is missing.")
        if profile["avatar_mesh_id"] != str(asset):
            await db.execute("UPDATE profiles SET avatar_mesh_id=?,face_media_id=?,face_approved=0,face_approved_at=NULL WHERE id=?",
                             (str(asset), texture, str(key)))
        await db.commit()
        return await profile_by_id(db, key)


@router.delete("/profiles/{key}/face-assets/{asset}")
async def delete_face_asset(request: Request, key: UUID, asset: UUID):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        await profile_by_id(db, key)
        path = profile_dir(request.app, str(key)) / f"avatar-{asset}.json"
        if not path.is_file():
            raise HTTPException(404, "This face asset is unavailable.")
        await db.execute("UPDATE profiles SET avatar_mesh_id=NULL,face_approved=0,face_approved_at=NULL WHERE id=? AND avatar_mesh_id=?",
                         (str(key), str(asset)))
        removed = path.with_suffix(".deleting")
        path.replace(removed)
        try:
            await db.commit()
        except BaseException:
            removed.replace(path)
            raise
        removed.unlink(missing_ok=True)
        return await profile_by_id(db, key)

ShapeAmount = Annotated[float, Field(ge=-1, le=1)]


class FaceShape(BaseModel):
    model_config = ConfigDict(extra="forbid")
    head: ShapeAmount = 0
    jaw: ShapeAmount = 0
    chin: ShapeAmount = 0
    nose: ShapeAmount = 0
    eyes: ShapeAmount = 0
    lips: ShapeAmount = 0


@router.post("/profiles/{key}/face-assets/{asset}/variants")
async def save_variant(request: Request, key: UUID, asset: UUID, shape: FaceShape):
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        profile = await profile_by_id(db, key)
        if not profile["consent_likeness"] or profile["avatar_mesh_id"] != str(asset):
            raise HTTPException(409, "The active face or its consent changed. Reopen the editor.")
        directory = profile_dir(request.app, str(key))
        original = directory / f"avatar-{asset}.json"
        if not original.is_file():
            raise HTTPException(404, "The selected mesh is missing.")
        mesh = json.loads(original.read_text(encoding="utf-8"))
        mesh["shape"] = shape.model_dump()
        generation = str(uuid4())
        target = directory / f"avatar-{generation}.json"
        try:
            target.write_text(json.dumps(mesh), encoding="utf-8")
            await db.execute("UPDATE profiles SET avatar_mesh_id=?,face_approved=0,face_approved_at=NULL WHERE id=?",
                             (generation, str(key)))
            await db.commit()
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        return await profile_by_id(db, key)
