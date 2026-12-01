import json
from collections.abc import AsyncIterator

import httpx


class OllamaEngine:
    def __init__(self, base_url: str, model: str):
        self.base_url, self.model = base_url.rstrip("/"), model

    async def models(self) -> list:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            response = await client.get(f"{self.base_url}/api/tags")
            response.raise_for_status()
            return response.json().get("models", [])

    async def readiness(self) -> dict:
        try:
            models = [item["name"] for item in await self.models()]
            return {"ready": self.model in models, "models": models, "required_model": self.model}
        except httpx.HTTPError:
            return {"ready": False, "error": "Ollama is unreachable.", "required_model": self.model}

    async def chat(self, messages: list[dict[str, str]], options: dict | None = None) -> AsyncIterator[dict]:
        payload = {"model": self.model, "messages": messages, "stream": True, "think": False}
        if options:
            payload["options"] = options
        async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=5), trust_env=False) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line:
                        data = json.loads(line)
                        if data.get("error"):
                            raise RuntimeError(data["error"])
                        yield data

    async def stream(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        async for data in self.chat(messages):
            token = data.get("message", {}).get("content", "")
            if token:
                yield token
