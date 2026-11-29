import asyncio, re, time
from collections.abc import AsyncIterator
from uuid import uuid4
from app.engines.llm.ollama import OllamaEngine


def speech_chunks(text: str) -> list[str]:
    """Conservative sentence splitter used for progressive *segment* TTS, not audio streaming."""
    clean = re.sub(r"```.*?```", " code omitted ", text, flags=re.S)
    clean = " ".join(clean.split())
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean) if s.strip()]


class SessionOrchestrator:
    def __init__(self, llm: OllamaEngine): self.llm = llm
    async def respond(self, prompt: str, history: list[dict[str, str]]) -> AsyncIterator[dict]:
        request_id, started, full = str(uuid4()), time.perf_counter(), ""
        yield {"type":"state", "state":"thinking", "request_id":request_id}
        try:
            async for token in self.llm.stream(history + [{"role":"user", "content":prompt}]):
                full += token
                yield {"type":"token", "text":token, "request_id":request_id}
            for chunk in speech_chunks(full):
                yield {"type":"speech_segment", "text":chunk, "request_id":request_id}
            yield {"type":"complete", "request_id":request_id, "latency_ms":round((time.perf_counter()-started)*1000)}
        except Exception as exc:
            yield {"type":"error", "request_id":request_id, "message":str(exc), "fallback":"text_input"}
        finally:
            yield {"type":"state", "state":"ready", "request_id":request_id}
