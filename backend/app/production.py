from fastapi.staticfiles import StaticFiles

from app.main import ROOT, app


@app.get("/health", include_in_schema=False)
async def origin_health():
    return {"status": "ok"}


app.mount("/", StaticFiles(directory=ROOT / "frontend" / "dist", html=True), name="frontend")
