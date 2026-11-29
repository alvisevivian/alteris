# API

- `GET /api/v1/health`: real Ollama and bridge readiness.
- `GET /api/v1/diagnostics`: host, RAM, NVML GPU (when available), LLM and bridge status.
- `GET/POST /api/v1/profiles`: profile metadata with required consent.
- `POST /api/v1/profiles/{id}/voice-reference`: local audio upload; it is not a claimed voice preview.
- `WS /api/v1/ws/conversation`: send `{prompt, history}`; receive state/token/speech_segment/complete/error events.

All endpoints are localhost-bound by the shipped scripts.
