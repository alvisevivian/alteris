<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/alteris-title-dark.gif">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/alteris-title-light.gif">
  <img alt="ALTERIS — animated blue ASCII wordmark" src="docs/assets/alteris-title-light.gif" width="100%">
</picture>

**A local conversational digital human workspace for Windows.**

[Quick start](#quick-start) · [Profile Studio](#profile-studio) · [Architecture](#architecture) · [Validation](#validation) · [Hosting](#hosting)

</div>

## Overview

Alteris combines local Ollama chat, Whisper speech recognition, Qwen3-TTS voice cloning and a browser-rendered facial mesh. The call workspace offers streaming text, conversation history, microphone and camera controls, and a collapsible conversation panel. The workspace opens directly in the saved theme.

Text-only shows the local conversation. Voice-only plays cloned speech. Standard uses the browser-rendered MediaPipe mesh and includes a higher quality preview mode. Cinematic displays a packaged Unreal Engine 5.6 character via local Pixel Streaming 2. Face Studio can show the matching scan, authoring, import and stage workflow. The runtime can switch among registered cooked maps. Select the face mode and speech model independently before a call.

## Quick start

Use Windows 11, Python 3.12, a current Node.js LTS and a running Ollama service. Install the NVIDIA driver for CUDA 12.8 and an NVIDIA GPU supported by the pinned PyTorch build. The target configuration is an RTX 5090 with 32 GB VRAM and 64 GB system RAM. The experimental Unreal path and the optional 1.7B voice models still require validation on that hardware. Initial setup needs network access and enough disk space for the CUDA runtime, weights and Ollama models. The runtime works without paid AI API credentials.

From the checkout in PowerShell:

```powershell
.\scripts\setup.ps1
.\scripts\download-models.ps1
.\scripts\start.ps1 -App
```

Alteris opens on `http://127.0.0.1:8010`. Use `-NoBrowser` to run it without opening a browser, `-SkipBuild` to reuse an up-to-date frontend, or `-Port` to pick a free port. The production server delivers the frontend and API on one origin. For development, run `.\scripts\start-development.ps1` and open port 3010. The backend runs on port 8011 by default and uses a separate development database. Stop the instance with `.\scripts\stop.ps1 -Port 8010` or `.\scripts\stop.ps1 -Port 3010` for development.

The first setup pins Windows CUDA PyTorch, Whisper, Qwen3-TTS and MediaPipe. The download script verifies model files against pinned versions and known digests. It reuses complete verified weights. These are the installed model sizes on the validation machine:

| Model | Purpose | Size (decimal) |
| --- | --- | ---: |
| `qwen3.5:9b` Q4_K_M | Ollama conversation | 6.55 GB |
| Whisper Small | Speech recognition | 486.2 MB |
| Qwen3-TTS 12Hz 0.6B Base | Authorized voice cloning | 2.52 GB |
| MediaPipe Face Landmarker float16/1 | Facial geometry | 3.76 MB |
| `smollm2:135m` | Ollama download validation, optional | 270.9 MB |

Use **Settings → Models** to download, retry or remove optional Ollama tags. Progress shows transferred bytes and the current layer’s known size. Ollama verifies the model before Alteris reports it as ready. The pinned Whisper, Qwen and Face Landmarker packages are installed by the download script.

## Profile Studio

1. Create a profile and enter the preferred language, speaking style and system instructions. Record consent for each likeness or voice you have permission to reproduce.
2. Upload images, audio or video in **References**, or record using the browser’s local microphone and camera. A single video can supply both a voice reference and facial frames. The Studio shows upload bytes, file preparation stages, and actual quality readings. Pick a voice reference and an image independently. A profile picture is optional and separate from the reconstructed face.
3. In **Voice**, confirm or correct the transcript, generate a sample and listen. Approve the voice if it is suitable. A new reference or generated preview requires fresh approval.
4. In **Avatar**, choose a front-facing reference with one visible face and generate the mesh. Preview movement and approve the result. Select Standard or Standard (high quality) as the experience mode to show the avatar during a call. Face Studio provides shape editing and mesh inspection.
5. Start a call and use the microphone to record a turn. Speech is transcribed locally. By default, review it in the composer before sending. Audio settings can submit the transcript automatically and end an active turn when speech stops. The microphone check records a disposable sample you can play before the call.

Profiles, preferences, conversations, prepared references, voice previews and mesh assets persist under the local data directory. Duplicating a profile copies its text configuration. It requires fresh consent and media for the duplicate. Deleting a profile deletes its conversations and Studio assets.

## Face Studio

Open Face Studio to inspect and adjust a Standard mesh, switch between saved faces or start a local multiview scan. A completed Meshroom scan can be imported into Unreal Editor. For an entirely local reconstruction, Blender can fit it to an authorized and aligned rig template. The Epic workflow can use the same scan as input to MetaHuman Identity, with an Editor solve and the required Epic service for Auto-Rig. Package and bind Unreal maps once to use them from the browser. Controls for camera, light, mesh components, expressions and appearance are populated from the loaded stage. [Face capture and editing](docs/FACE_CAPTURE.md) · [Unreal authoring and Windows commands](docs/UNREAL_SETUP.md)

## Voice Studio

Open **Voice Studio** in the top navigation. Use **Manage profile voices** to upload or record a voice reference, check the transcript, generate a preview and approve it on the existing profile. The voice is then available for both the call workspace and Voice Studio.

**Text to speech** produces playable WAV files with waveforms, timing and GPU measurements where available. Qwen Base 0.6B and 1.7B and Chatterbox Multilingual v2 support authorized reference cloning. Chatterbox adds native emotion intensity and generation guidance. Select a recorded delivery or let Ollama select one from the profile's approved references during conversation. VoiceDesign 1.7B creates a new voice from written direction. **Settings → Models** installs or removes the optional Qwen models. Chatterbox uses a separate environment installed by its Windows script. [Voice setup and capabilities](docs/VOICE_CLONING.md)

In **Voice chat**, leave **Auto-detect when I stop speaking** off to submit each turn with **Stop & send**. Turn it on to send after a short pause. After each spoken reply the microphone returns to listening. End the chat to release the microphone. The Conversation model option applies only to Voice Studio. Automatic uses the configured local model when installed and an available local conversation model otherwise. Microphone capture needs a secure browser context and permission.

## Architecture

React and Vite serve a same-origin application through FastAPI. SQLite stores profiles, preferences, history and job states. PyAV uses FFmpeg libraries to decode and extract media. Whisper preprocesses and transcribes locally. Ollama streams assistant text to the browser. The browser requests cloned audio in sentence-sized segments, plays it locally and drives the WebGL avatar from the playback signal. MediaPipe derives a personalized face mesh and depth estimate from the selected reference, and WebGL applies local deformation and renders the texture.

Whisper, Ollama, Qwen and Chatterbox perform inference locally. The Unreal bridge starts the packaged renderer and supports camera, visibility, morph, and appearance controls when the authored assets expose them. Rhubarb supplies optional timing for mouth shapes. The optional local Audio2Face provider receives synthesized PCM WAV clips and streams the actor's synchronized audio and video over WebRTC after the documented stage setup. [Unreal architecture and installation](docs/UNREAL_SETUP.md)

- [Qwen3-TTS source and technical documentation](https://github.com/QwenLM/Qwen3-TTS)
- [faster-whisper implementation](https://github.com/SYSTRAN/faster-whisper)
- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
- [Ollama model API](https://docs.ollama.com/api/pull)

## Validation

These measurements came from the earlier Standard and Qwen Base 0.6B pipeline on an RTX 5090 with driver 621.24 and PyTorch 2.8.0+cu128. The optional engines and updated runtime have separate validation requirements.

| Operation | Measured result |
| --- | --- |
| CUDA smoke test | BF16 matrix multiplication on device capability 12.0 |
| Whisper Small, 6.31 s reference | 18.65 s cold, 187 ms warm on CUDA |
| Qwen3-TTS CUDA, cold | 2.48 s audio in 24.00 s |
| Qwen3-TTS CUDA, warm | 2.16 s audio in 3.53 s, 1.64× real-time factor |
| Mesh from synthetic 512 px frame | 486 vertices, 962 triangles in 43 ms |
| Edge avatar in Performance mode | 30 measured FPS |
| Browser send to first cloned audio | 12.68 s on one fresh-server test |
| Ollama single short reply | 3.50 s first token, 3.55 s total, 163.12 tokens/s evaluation |

`pytest` checks profile/settings persistence, deletion, and private access. `npm test` checks immediate access on first load and refresh with both motion preferences. The synthetic live test exercised browser camera and microphone streams, real Whisper transcription, streaming replies, actual Qwen playback and interruption, and a 390 px layout. The local API test also exercised audio, PNG and MKV uploads, face frame and audio extraction, voice and avatar approval, and persisted chat. WebKit iPhone emulation passed the mobile layout, settings, call controls and WebGL avatar. Physical iPhone Safari through the public tunnel and every advertised media format still need independent validation.

The current Standard pipeline uses relative landmark depth and a frontal capture texture. Cinematic requires a prepared rig and cooked scene. Unreal packaging, optional CUDA voice models and GPU inference and streaming throughput require validation on the target machine. Offline scan-to-rig fitting was executed with synthetic data in Blender, including an FBX reimport and albedo transfer. The [technical audit](docs/TECHNICAL_AUDIT.md) records dependency and workflow choices.

## Hosting

The default server binds to loopback and denies requests addressed to other hostnames. The production launcher can be started on port 8000 after the existing origin service has been intentionally removed from that port. The existing tunnel can retain its current route when it preserves the public Host header. Remote mode requires the exact public hostname in `ALTERIS_REMOTE_HOST`, a unique secret of at least 20 characters in `ALTERIS_REMOTE_PASSWORD` in the server process environment, and verified end-to-end HTTPS. HTTP authentication defaults to username `alteris`. Keep credentials outside the repository. A deliberately shared workspace can set `ALTERIS_SHARED_LOGIN=1` and provide an explicit `ALTERIS_REMOTE_USER` and `ALTERIS_REMOTE_PASSWORD` in the server environment. Both origins then show the same profiles, media, history and preferences. This mode is for material approved for public sharing. Permanent deletion, model maintenance and host configuration remain local. Accounts for multiple independent users and public replica creation are outside this single-user setup.

Before changing the origin, validate unauthenticated access denial and authenticated HTML, HTTP streaming, microphone permissions and private media from a separate client. Plan a rollback to the old origin process. This development checkpoint has not replaced the existing Holodeck service.

## Diagnostics and troubleshooting

- Run `.\scripts\diagnostics.ps1 -Port 8010` to see driver information, dependency versions and local measurements. In the browser, open **Settings → Diagnostics** for GPU utilization and temperature, VRAM and RAM, and recent inference timings.
- If an occupied port prevents startup, choose a different one. The stop script only stops recorded Alteris processes with a matching identity.
- If speech or media fails, rerun `.\scripts\install-runtime.ps1` and `.\scripts\download-models.ps1`. Whisper 1.2.1 requires the pinned PyAV version in this build. The optional Qwen SoX/FlashAttention notices do not prevent the tested local WAV/SDPA path.
- If a camera or microphone is unavailable, confirm it is selected correctly and grant browser permission. Remote capture requires HTTPS.
- Choose the local Ollama endpoint and keep-alive period in Settings. Use **Performance → Unload idle models** to release memory when the local engines are idle.
- Open **Advanced** to confirm the active paths, read recent backend logs, or restore preference defaults. The server writes local JSON logs under `logs`. Keep media and model directories outside Git.
