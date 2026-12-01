import asyncio
import json
import logging
from uuid import UUID, uuid4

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
        if current["avatar_mesh_id"]:
            (directory / f"avatar-{current['avatar_mesh_id']}.json").unlink(missing_ok=True)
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
