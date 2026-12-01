from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.main import ROOT, app


@app.get("/health", include_in_schema=False)
async def origin_health():
    return {"status": "ok"}


public_root = ROOT / 'frontend' / 'dist'


@app.get('/voice-studio', include_in_schema=False)
@app.get('/voice-studio/', include_in_schema=False)
async def voice_studio():
    return FileResponse(public_root / 'index.html', headers={'Cache-Control': 'no-store'})


app.mount('/', StaticFiles(directory=public_root, html=True), name='frontend')
