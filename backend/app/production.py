from fastapi.staticfiles import StaticFiles

from app.main import ROOT, app

app.mount("/", StaticFiles(directory=ROOT / "frontend" / "dist", html=True), name="frontend")
