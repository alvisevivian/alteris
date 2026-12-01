import json
import re
from collections.abc import AsyncIterator

import httpx


def is_cloud(name: str, details: dict | None = None) -> bool:
    info = details or {}
    return bool(info.get('remote_model') or info.get('remote_host') or re.search(r'(?:[:_-])cloud(?:$|[-_:])', name.lower()))


class OllamaEngine:
    def __init__(self, base_url: str, model: str):
        self.base_url, self.model = base_url.rstrip("/"), model

    async def models(self) -> list:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            response = await client.get(f"{self.base_url}/api/tags")
            response.raise_for_status()
            return [item for item in response.json().get('models', []) if not is_cloud(item['name'], item)]

    async def readiness(self) -> dict:
        try:
            models = [item["name"] for item in await self.models()]
            return {"ready": self.model in models, "models": models, "required_model": self.model}
        except httpx.HTTPError:
            return {"ready": False, "error": "Ollama is unreachable.", "required_model": self.model}

    async def chat(self, messages: list[dict[str, str]], options: dict | None = None,
                   keep_alive_minutes: int | None = None) -> AsyncIterator[dict]:
        payload = {"model": self.model, "messages": messages, "stream": True, "think": False}
        if options:
            payload["options"] = options
        if keep_alive_minutes is not None:
            payload["keep_alive"] = f"{keep_alive_minutes}m"
        async with httpx.AsyncClient(timeout=httpx.Timeout(180, connect=5), trust_env=False) as client:
            if is_cloud(self.model):
                raise ValueError('Choose an installed local Ollama model. Cloud inference is disabled in Alteris.')
            info = await client.post(f'{self.base_url}/api/show', json={'model': self.model}, timeout=5)
            info.raise_for_status()
            if is_cloud(self.model, info.json()):
                raise ValueError('Choose an installed local Ollama model. Cloud inference is disabled in Alteris.')
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line:
                        data = json.loads(line)
                        if data.get("error"):
                            raise RuntimeError(data["error"])
                        yield data

    async def unload(self):
        async with httpx.AsyncClient(timeout=10, trust_env=False) as client:
            response = await client.post(f"{self.base_url}/api/chat", json={"model": self.model, "messages": [], "keep_alive": 0, "stream": False})
            response.raise_for_status()

    async def stream(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        async for data in self.chat(messages):
            token = data.get("message", {}).get("content", "")
            if token:
                yield token
