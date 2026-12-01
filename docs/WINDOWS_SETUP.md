# Setting up Alteris on Windows

See [Quick start](../README.md#quick-start) for the tested Windows 11 procedures and requirements. Start with `scripts\setup.ps1`, then use `scripts\download-models.ps1` and `scripts\start.ps1 -App`. Installation uses the repository’s virtual environment and regular Windows user permissions.

The production launcher starts frontend and API on one local port. Choose a free port when another service already uses the default. Development uses two ports and a separate data directory unless you set `DATA_DIR`. The app window option requires Microsoft Edge.

The official CUDA PyTorch, Qwen3-TTS, faster-whisper, PyAV and MediaPipe packages are pinned in `scripts\install-runtime.ps1`. The model verification script reuses existing files that match the known revision and checksum. See the [README troubleshooting notes](../README.md#diagnostics-and-troubleshooting) if the local service is unavailable.
