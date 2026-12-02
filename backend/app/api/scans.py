from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.api.media import ASSETS, find_media, media_dir, profile_dir, public
from app.api.workspace import database, profile_by_id
from app.engines.animation.editor import editor_path
from app.engines.animation.scan import read_job
from app.engines.animation.rig_fit import configuration, read_fit

router = APIRouter(prefix="/profiles/{profile}/scans")


class References(BaseModel):
    media: list[UUID] = Field(min_length=1, max_length=300)


async def directory(request, profile):
    if request.url.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise HTTPException(403, "Run multiview reconstruction on the host computer.")
    async with database(request) as db:
        owner = await profile_by_id(db, profile)
    if not owner["consent_likeness"]:
        raise HTTPException(409, "Record likeness consent before preparing a scan.")
    return profile_dir(request.app, str(profile)) / "scans"


@router.get("")
async def list_scans(request: Request, profile: UUID):
    folder = await directory(request, profile)
    engine = request.app.state.scans
    return {"installed": bool(engine.executable()), "editor_installed": bool(editor_path()),
            "rig_fit_configured": bool(configuration(request.app.state.data_dir)), "jobs": engine.list(folder)}


@router.post("", status_code=202)
async def reconstruct(request: Request, profile: UUID, body: References):
    folder = await directory(request, profile)
    refs = []
    async with database(request) as db:
        await db.execute("BEGIN IMMEDIATE")
        owner = await profile_by_id(db, profile)
        if not owner["consent_likeness"]:
            raise HTTPException(409, "Likeness consent has changed.")
        for media in dict.fromkeys(body.media):
            item = public(await find_media(db, str(profile), str(media)))
            base = media_dir(request.app, str(profile), str(media))
            frames = item["details"].get("frames", [])
            if item["stage"] != "ready" or not frames:
                raise HTTPException(409, "Choose processed photographs or video with prepared frames.")
            suffix = Path(item["filename"]).suffix.lower()
            if item["kind"] == "image" and suffix in {".jpg", ".jpeg", ".png"}:
                refs.append((base / "source", suffix))
            else:
                refs.extend((base / name, ".jpg") for name in frames if ASSETS.get(name) == "image/jpeg")
        if len(refs) < 3:
            raise HTTPException(422, "Select at least three overlapping views. A full head scan usually needs many more.")
        try:
            return request.app.state.scans.start(str(profile), folder, refs)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc


@router.post("/{job}/cancel", status_code=204)
async def cancel(request: Request, profile: UUID, job: UUID):
    await directory(request, profile)
    await request.app.state.scans.cancel(str(profile), str(job))


@router.post("/{job}/unreal-import", status_code=202)
async def import_mesh(request: Request, profile: UUID, job: UUID, rigged: bool = False):
    folder = (await directory(request, profile)) / str(job)
    if not (folder / "job.json").is_file():
        raise HTTPException(404, "Scan job not found.")
    scan = read_job(folder)
    if scan["stage"] != "Completed" or not scan.get("meshes"):
        raise HTTPException(409, "Complete a multiview scan before importing a mesh.")
    if rigged and (read_fit(folder, False) or {}).get("state") != "Rig exported":
        raise HTTPException(409, "Export an offline rig before importing it.")
    try:
        request.app.state.scans.import_mesh(profile, folder, rigged)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"state": "Importing"}


@router.post("/{job}/unreal-import/cancel", status_code=204)
async def cancel_import(request: Request, profile: UUID, job: UUID):
    await directory(request, profile)
    await request.app.state.scans.cancel_import(str(profile), str(job))


@router.post("/{job}/rig-fit", status_code=202)
async def fit_rig(request: Request, profile: UUID, job: UUID):
    folder = (await directory(request, profile)) / str(job)
    if not (folder / "job.json").is_file():
        raise HTTPException(404, "Scan job not found.")
    scan = read_job(folder)
    source = next((Path(p).resolve() for p in scan.get("meshes", []) if Path(p).suffix.lower() == ".obj"), None)
    if scan["stage"] != "Completed" or not source or not source.is_relative_to((folder / "output").resolve()) or not source.is_file():
        raise HTTPException(409, "Complete a multiview scan with an OBJ mesh first.")
    config = configuration(request.app.state.data_dir)
    if not config:
        raise HTTPException(409, "Configure Blender and the approved local face rig template.")
    try:
        request.app.state.scans.fit_rig(profile, folder, source, config)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"state": "Fitting"}


@router.post("/{job}/rig-fit/cancel", status_code=204)
async def cancel_fit(request: Request, profile: UUID, job: UUID):
    await directory(request, profile)
    await request.app.state.scans.cancel_fit(str(profile), str(job))
