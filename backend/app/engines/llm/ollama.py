import json
from collections.abc import AsyncIterator
import httpx


class OllamaEngine:
    def __init__(self, base_url: str, model: str): self.base_url, self.model = base_url.rstrip("/"), model

    async def readiness(self) -> dict:
        try:
            async with httpx.AsyncClient(timeout=3) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                response.raise_for_status()
                models = [item["name"] for item in response.json().get("models", [])]
                return {"ready": self.model in models, "models": models, "required_model": self.model}
        except httpx.HTTPError as exc:
            return {"ready": False, "error": str(exc), "required_model": self.model}

    async def stream(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        payload = {"model": self.model, "messages": messages, "stream": True}
        async with httpx.AsyncClient(timeout=None) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line:
                        data = json.loads(line)
                        token = data.get("message", {}).get("content", "")
                        if token: yield token
