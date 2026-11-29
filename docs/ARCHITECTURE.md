# Architecture

`React/Vite → WebSocket → FastAPI session orchestrator → Ollama` is the functioning text path. The orchestrator emits state, token, speech-segment and completion events. Speech segments are text units; they are not misrepresented as native streamed audio.

SQLite stores profiles, conversations and messages. Audio/profile data live under ignored `data/`. FastAPI reports independent readiness for Ollama and the local Unreal animation bridge. The bridge deliberately has no fabricated server: unavailable means unavailable.

Future path: `microphone → VAD/STT → orchestrator → TTS clips → A2F/ACE → MetaHuman → Pixel Streaming`, with one session/timeline identifier passed downstream. Each link is isolated so failure degrades to the prior usable mode.
