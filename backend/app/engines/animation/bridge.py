import httpx

class AnimationBridge:
    def __init__(self, url: str): self.url = url.rstrip("/")
    async def readiness(self) -> dict:
        try:
            async with httpx.AsyncClient(timeout=2) as client:
                response = await client.get(f"{self.url}/health"); response.raise_for_status(); return response.json()
        except httpx.HTTPError as exc: return {"ready": False, "error": str(exc)}
    async def enqueue_audio(self, clip_url: str, timeline_ms: int, session_id: str) -> None:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.post(f"{self.url}/v1/animation/audio", json={"clip_url":clip_url,"timeline_ms":timeline_ms,"session_id":session_id})
            response.raise_for_status()
