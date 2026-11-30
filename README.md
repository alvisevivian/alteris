<div align="center">

# ALTERIS

**A local-first conversational digital human platform.**

Local intelligence. Personalized voices. Real-time digital humans.

![Platform](https://img.shields.io/badge/Platform-Windows-2563eb?style=flat-square)
![Inference](https://img.shields.io/badge/Inference-Local-15803d?style=flat-square)
![Target GPU](https://img.shields.io/badge/Target-RTX%205090-76b900?style=flat-square)
![Status](https://img.shields.io/badge/Status-Foundation%20implemented-d97706?style=flat-square)

[Overview](#overview) · [Quick start](#quick-start) · [Architecture](#architecture) · [Profile studio](#profile-studio) · [Diagnostics](#diagnostics-and-troubleshooting)

</div>

---

## Overview

Alteris is designed to bring conversational AI, personalized voice synthesis and expressive 3D digital humans together in a single local Windows application. Conversations, profiles, voice references, model weights and diagnostic data remain on the target machine by default.

> [!IMPORTANT]
> **Current status — v0.1.0 foundation.** The text-chat path is implemented with real Ollama streaming. Speech-to-text requires target-PC configuration and validation. Qwen3-TTS voice cloning, NVIDIA Audio2Face/ACE, MetaHuman and Pixel Streaming are not yet fully integrated. The application reports actual component readiness rather than simulating successful operation.

### Implementation status

| Component | Available in this repository | Remaining work |
| :--- | :--- | :--- |
| Local intelligence | FastAPI WebSocket orchestration and real Ollama streaming | Install Ollama and pull a compatible model |
| Profile studio | SQLite persistence, consent gate and local audio upload | Real voice preview and approval integration |
| Speech recognition | Lazy faster-whisper adapter with VAD flag | Compatible CUDA/cuDNN installation and audio validation |
| Voice synthesis | Sentence segmentation and Qwen-TTS integration boundary | Pin official Qwen3-TTS release, implement adapter and download weights |
| Digital human | Unreal project and AlterisBridge plugin scaffold | MetaHuman, ACE/A2F integration and Pixel Streaming |
| User interface | Responsive local web UI, startup glyph animation and readiness state | Live Pixel Streaming video surface |
| Operations | Windows setup, start, stop, diagnostics scripts and CI | Validate on target hardware |

### Experience modes

| Mode | Intended behavior |
| :--- | :--- |
| **Cinematic** | Planned high-quality Unreal/MetaHuman rendering and HQ voice synthesis |
| **Performance** | Planned lower-cost Unreal rendering and faster voice synthesis |
| **Voice** | No Unreal rendering; preserves GPU headroom once TTS is validated |
| **Text** | Text conversation when speech or rendering is unavailable; requires a working LLM |

---

## Quick start

### 01 / Prerequisites

The target machine is Windows with an NVIDIA RTX 5090 (32 GB VRAM) and 64 GB RAM. These are development targets, not verified minimum requirements.

Install the following official software before running setup.

| Software | Purpose | Official download |
| :--- | :--- | :--- |
| Git for Windows | Clone and update the repository | [Download](https://git-scm.com/download/win) |
| Python 3.12 or 3.11 | Backend and AI environments; include the Python Launcher | [Download](https://www.python.org/downloads/windows/) |
| Node.js LTS | Frontend and npm dependencies | [Download](https://nodejs.org/) |
| Ollama | Local LLM runtime | [Download](https://ollama.com/download/windows) |
| NVIDIA driver | GPU support | [Download](https://www.nvidia.com/Download/index.aspx) |
| FFmpeg | Audio utilities | [Download](https://ffmpeg.org/download.html) |

For the separate 3D integration, install [Epic Games Launcher / Unreal Engine](https://www.unrealengine.com/download), [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/) and the appropriate [NVIDIA ACE / Audio2Face](https://developer.nvidia.com/ace) components. See [Unreal Engine integration](#unreal-engine-integration) before choosing versions.

Open PowerShell and check your environment:

```powershell
git --version
py -3.12 --version
node --version
npm --version
ollama --version
ffmpeg -version
nvidia-smi
```

If using Python 3.11, substitute `py -3.11 --version`. Reopen PowerShell after installing missing tools.

### 02 / Clone and install

```powershell
cd $HOME
git clone https://github.com/alvisevivian/alteris.git
cd alteris
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup.ps1
```

GitHub authentication may be required because the repository is private. The repeatable setup script creates a project-local Python environment, installs backend and frontend dependencies, and prepares local data directories.

It intentionally does not install GPU drivers, CUDA, Unreal or ACE automatically: these vendor-managed components are version-sensitive and may require licensing or sign-in.

### 03 / Download the language model

Start Ollama if it is not already running. The default candidate is `qwen3.5:9b`. Confirm the exact model tag in the [Ollama model library](https://ollama.com/library) before downloading.

```powershell
.\scripts\download-models.ps1
ollama list
.\scripts\diagnostics.ps1
```

The download script currently handles the Ollama model only. STT and TTS weights require the separate compatibility and integration steps below. To select a different installed LLM, set `OLLAMA_MODEL` in your local `.env` and use the matching tag with `download-models.ps1 -OllamaModel '<model-tag>'`.

A backend-not-running warning from diagnostics before startup is expected.

### 04 / Launch Alteris

Choose **one** of the following commands.

| Launch mode | PowerShell command |
| :--- | :--- |
| Dedicated Microsoft Edge app window | ` .\scripts\start.ps1 -App ` |
| Default browser | ` .\scripts\start.ps1 ` |
| Start services without opening a browser | ` .\scripts\start.ps1 -NoBrowser ` |

The dedicated window and browser use the same local UI.

| Service | Address |
| :--- | :--- |
| Alteris web app | [localhost:3000](http://localhost:3000) |
| Backend | [127.0.0.1:8000](http://127.0.0.1:8000) |
| Readiness API | [127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health) |

The blue ASCII eye blinks twice, pulls back to reveal the android, then dissolves into the ALTERIS title and dashboard. Reduced-motion users see a brief title instead.

### 05 / Stop and restart

The startup script records child process IDs in ignored logs. To stop the application:

```powershell
.\scripts\stop.ps1
```

For later sessions, open PowerShell in the cloned repository and run the preferred start command again.

---

## Architecture

### Implemented text path and intended speech/video pipeline

```mermaid
flowchart TD
    UI["React / Vite"] -->|"WebSocket"| API["FastAPI session orchestrator"]
    API --> LLM["Ollama · local LLM"]
    LLM --> API
    API -->|"State and token events"| UI
    API --> DB[("SQLite · profiles and conversations")]
    MIC["Microphone"] -.-> STT["VAD / Speech-to-text"]
    STT -.-> API
    API -.-> TTS["Qwen3-TTS · audio clips"]
    TTS -.-> A2F["NVIDIA ACE / Audio2Face"]
    A2F -.-> UE["Unreal Engine · MetaHuman"]
    UE -.-> PS["Pixel Streaming"]
    PS -.-> UI
```

Solid connections show the implemented text and persistence architecture. Dashed connections show the intended speech and video integration path, which requires further implementation or validation.

The orchestrator emits state, token, speech-segment and completion events. Speech segments are text units, not native streamed audio. The planned speech/video path passes a common session and timeline identifier downstream so audio and facial animation can be synchronized. Each link is isolated to allow degradation to the prior usable mode.

SQLite stores profiles, conversations and messages. Audio and profile data live under ignored `data/`. FastAPI reports independent readiness for Ollama and the local Unreal animation bridge. No fabricated animation server is included.

### Model and GPU configuration

| Layer | Technology |
| :--- | :--- |
| Language model | Ollama · configurable 9B-class candidate |
| Speech recognition | faster-whisper / CTranslate2 with VAD |
| Voice cloning | Qwen3-TTS · intended integration |
| Facial animation | NVIDIA ACE / Audio2Face · intended integration |
| Rendering | Unreal Engine / MetaHuman · intended integration |
| Frontend | React / Vite |
| Backend and persistence | FastAPI / SQLite |

#### Blackwell compatibility

For RTX 5090, use an official [PyTorch](https://pytorch.org/get-started/locally/) Windows CUDA wheel explicitly supporting Blackwell (CUDA 12.8 or newer is expected for sm_120). Use the official installation selector for the exact command and run it in the appropriate project Python environment.

Validate the installed build from the repository root:

```powershell
.\.venv\Scripts\python.exe -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0), torch.cuda.get_device_capability())"
```

The expected GPU capability is `(12, 0)`. Install faster-whisper in the same compatible environment and consult the [faster-whisper documentation](https://github.com/SYSTRAN/faster-whisper) and [CTranslate2 installation guide](https://opennmt.net/CTranslate2/installation.html) for the matching CUDA and cuDNN package requirements. PyTorch compatibility alone does not establish CTranslate2 compatibility.

Use the current official requirements rather than installing an arbitrary combination of DLLs. Speech recognition still needs a real audio test on the target PC.

---

## Profile studio

Create separate profiles for authorized individuals. Keep consent records and approvals with each profile. Voice-only profiles remain valid.

### Voice capture and cloning

1. Obtain explicit permission to reproduce the person's voice.
2. Record 2–5 minutes of clean mono WAV or FLAC audio in a quiet room. Use a consistent microphone and avoid clipping.
3. Create a profile with consent, upload the reference and its transcript, and inspect the locally stored result.
4. Once the TTS adapter is implemented, generate sample speech, compare it with the original and approve only a satisfactory result.

The intended first workflow uses **zero-shot conditioning**, not model training.

> [!NOTE]
> The Qwen3-TTS adapter is intentionally disabled until the exact [official Qwen3-TTS release](https://github.com/QwenLM/Qwen3-TTS) and API are confirmed on the target PC. Pin that release, implement the documented `QwenTTSEngine.synthesize` call and validate generated previews before marking a profile voice-approved. Uploading reference audio alone does not clone a voice.

### Face capture and likeness approval

1. Obtain explicit permission to reproduce the person's likeness.
2. Capture the face with [Live Link Face](https://apps.apple.com/app/live-link-face/id1495370836) and the MetaHuman Identity workflow. Use even lighting, a neutral expression and an unobstructed face.
3. Create or import the MetaHuman Identity and the approved MetaHuman in Unreal Engine.
4. Preview the front, left and right angles and test facial rig response.
5. Approve the likeness and save the licensed asset outside Git.

Epic account access, iPhone capture, likeness approval and MetaHuman asset import are manual steps. The existing browser application cannot perform them automatically.

## Unreal Engine integration

> [!IMPORTANT]
> The included AlterisBridge module is a narrow plugin scaffold. The actual ACE audio endpoint, facial animation pipeline and browser video surface still need implementation and validation. Installing the vendor tools alone will not enable an animated avatar.

Choose an Unreal Engine version supported by the installed NVIDIA ACE/Audio2Face integration, then:

1. Open `unreal/Alteris.uproject` in that Unreal version.
2. Install the matching vendor-distributed ACE/Audio2Face plugins manually.
3. Add the licensed MetaHuman to `/Game` and create `/Game/Maps/AlterisStage`.
4. Build the project using the script below, replacing the example path with the actual installation directory.

```powershell
.\scripts\build-unreal.ps1 -UnrealEngineRoot 'C:\Program Files\Epic Games\UE_5.x'
```

For the remaining bridge integration, bind an endpoint that receives generated clip URLs with `session_id` and `timeline_ms`, routes audio into the ACE/A2F graph, and validates blendshape output. Follow the [official Unreal Pixel Streaming documentation](https://dev.epicgames.com/documentation/en-us/unreal-engine/pixel-streaming-in-unreal-engine) for the selected Unreal version. Record actual FPS and audio/video offset.

The repository does not include proprietary ACE implementations or licensed MetaHuman assets.

---

## API reference

All endpoints are localhost-bound by the shipped scripts.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| GET | `/api/v1/health` | Actual Ollama and animation bridge readiness |
| GET | `/api/v1/diagnostics` | Host, RAM, NVML GPU (when available), LLM and bridge status |
| GET / POST | `/api/v1/profiles` | Profile metadata; consent required for creation |
| POST | `/api/v1/profiles/{id}/voice-reference` | Local reference audio upload; not a voice preview |
| WebSocket | `/api/v1/ws/conversation` | Conversation input and streaming events |

The conversation WebSocket accepts `{prompt, history}` and emits `state`, `token`, `speech_segment`, `complete` and `error` events.

## Diagnostics and troubleshooting

Run diagnostics from the repository root:

```powershell
.\scripts\diagnostics.ps1
```

This checks available commands, GPU status and live backend diagnostics when the API is running. A `degraded` state is a genuine readiness state, not a simulated success or generic failure screen.

### Common problems

| Problem | What to check |
| :--- | :--- |
| Ollama unavailable | Start Ollama with `ollama serve` if it is not already running; inspect installed models with `ollama list` |
| Model not found | Confirm the exact tag and configured `OLLAMA_MODEL` |
| Port 3000 or 8000 occupied | Identify the existing process; if Alteris is already running, open its UI instead of launching again |
| GPU check fails | Update the NVIDIA driver and verify the PyTorch/CUDA pairing |
| STT unavailable | Verify the faster-whisper, CTranslate2 and cuDNN requirements; use text input meanwhile |
| TTS unavailable | Continue using text chat; do not mark the voice profile complete |
| A2F / Unreal unavailable | Use text, or voice after actual TTS validation; finish the vendor integration |
| Startup fails | Review the backend and frontend log files below |

```powershell
Get-Content .\logs\api.err.log -Tail 100
Get-Content .\logs\ui.err.log -Tail 100
```

Export only sanitized diagnostics. Do not include conversation bodies, voice references, biometric assets, model data or secrets.

### Performance validation

`scripts/benchmark.ps1` is intentionally limited until the real speech and avatar components are installed.

| Metric | Design target |
| :--- | :--- |
| Voice mode · first speech | 1–3 s |
| Performance mode · first speech | 2–4 s |
| Cinematic mode · first speech | 2–5 s |
| Rendering | 30–60 FPS |
| Audio/video synchronization | Under 100 ms |

These are **targets, not measured results**. On the RTX 5090, measure cold and warm first LLM token, end-of-speech to transcript, first TTS sample, first presented frame, FPS, NVML VRAM, RAM and lip/audio offset using a clap or marker. Capture the mode, exact model tags, driver, CUDA, Unreal and plugin versions with each run.

---

## Privacy, licensing and scope

Alteris binds to localhost by default. LAN exposure requires authentication and HTTPS and is intentionally not enabled by a checkbox.

Only create voice or face profiles with the individual's explicit authorization. The Profile Studio API rejects profiles without consent. Audio references remain local, are ignored by Git and are not sent by the backend to external services.

Do not commit model weights, biometric recordings, MetaHuman or Epic assets, ACE/Audio2Face packages, tokens or secrets. Vendor licensing and distribution requirements apply. No RAG, personality imitation, barge-in or automatic model unloading is implemented in v0.1.0.

### Original reference documents

The information from the original documentation is consolidated above for convenient reading. The existing files remain available and unchanged.

[Architecture](docs/ARCHITECTURE.md) · [Windows setup](docs/WINDOWS_SETUP.md) · [Voice cloning](docs/VOICE_CLONING.md) · [Face capture](docs/FACE_CAPTURE.md) · [Unreal setup](docs/UNREAL_SETUP.md) · [API](docs/API.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Performance](docs/PERFORMANCE.md)

---

<div align="center">

**ALTERIS**  
A new form of human interaction.

</div>
