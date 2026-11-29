# ALTERIS

**A local-first conversational digital-human platform for Windows.** Alteris keeps conversation, profiles, voice references, model weights and diagnostics on the target machine by default.

> Status: foundation implemented. The text-chat path is real when Ollama is installed; STT, Qwen3-TTS cloning, NVIDIA Audio2Face/ACE, MetaHuman and Pixel Streaming require the documented target-PC integration and validation. Nothing in this repository fakes their readiness.

## What is in this repository

| Area | Implemented now | Requires target-PC setup |
|---|---|---|
| Local chat | FastAPI WebSocket orchestration + real Ollama streaming | Pull a compatible Ollama model |
| Profiles | SQLite persistence, explicit consent gate, local audio upload | Real TTS preview adapter |
| STT | Lazy faster-whisper adapter with VAD flag | CUDA/cuDNN-compatible install and real audio test |
| Voice | Sentence segmentation and Qwen-TTS integration boundary | Verify current Qwen3-TTS release API, download weights |
| Avatar | UE project + bridge plugin scaffold | MetaHuman, ACE/A2F plugin, Pixel Streaming setup |
| UI | Responsive local web interface, startup glyph animation, readiness state | Pixel Streaming video surface wiring |
| Operations | Windows setup/start/stop/diagnostics scripts and CI | Run them on the RTX 5090 target |

## Quick start (Windows)

1. Install [Git](https://git-scm.com/download/win), Python 3.12 (or 3.11), [Node.js LTS](https://nodejs.org/), [Ollama](https://ollama.com/download/windows), NVIDIA driver, and [FFmpeg](https://ffmpeg.org/download.html). For Unreal, also install [Epic Games Launcher / Unreal Engine](https://www.unrealengine.com/download) and Visual Studio Build Tools.
2. Clone this repository and open PowerShell in it.

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup.ps1
.\scripts\download-models.ps1
.\scripts\diagnostics.ps1
.\scripts\start.ps1
```

Open `http://localhost:3000`. The backend is at `http://127.0.0.1:8000`; its honest readiness endpoint is `/api/v1/health`.

`setup.ps1` is repeatable and uses a project-local Python environment. `start.ps1` records child PIDs in ignored logs; run `stop.ps1` to end them.

## Model and GPU policy

The default is `qwen3.5:9b`, a current 9B-class local Ollama candidate appropriate to start fitting alongside speech and rendering workloads. Before downloading, run `ollama search qwen3.5` and confirm the exact current tag; tags are not hard-coded as facts. Use `OLLAMA_MODEL` in `.env` to select another installed model.

For RTX 5090/Blackwell, install a current official PyTorch CUDA 12.8-or-newer Windows build, then validate `torch.cuda.get_device_capability()` reports `(12, 0)`. Follow the **current** faster-whisper/CTranslate2 CUDA and cuDNN instructions rather than copying a guessed DLL set. See [Windows setup](docs/WINDOWS_SETUP.md).

## Safety and privacy

Only create voice/face profiles with the person’s explicit authorization. The Profile Studio API blocks profiles with no consent. Audio references are local, ignored by Git, and never sent by the backend to an external service. Alteris binds to localhost by default. LAN exposure needs authentication and HTTPS; it is intentionally not enabled by a checkbox.

## Modes

- **Cinematic:** planned MetaHuman/UE cinematic preset + HQ TTS.
- **Performance:** planned lower-cost UE preset + fast TTS.
- **Voice:** no UE rendering; preserves GPU headroom.
- **Text fallback:** available whenever audio, STT, rendering, or LLM readiness is degraded.

Performance figures (voice first speech 1–3s, performance 2–4s, cinematic 2–5s, 30–60 FPS and <100ms A/V sync) are measurement targets, not promises. `scripts/benchmark.ps1` is intentionally limited until real components are installed.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Windows setup](docs/WINDOWS_SETUP.md) · [Voice cloning](docs/VOICE_CLONING.md)
- [Face capture](docs/FACE_CAPTURE.md) · [Unreal setup](docs/UNREAL_SETUP.md) · [API](docs/API.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md) · [Performance validation](docs/PERFORMANCE.md)

## Licensed components and limits

Do not commit model weights, biometric recordings, MetaHuman assets, Epic assets, ACE/Audio2Face packages, tokens or secrets. Their licenses and distribution workflows belong to their vendors. No RAG, personality imitation, barge-in, or automatic model unloading is implemented in v0.1.0.
