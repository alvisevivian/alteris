# Windows setup and validation

Install official current releases of Python, Node, Ollama, NVIDIA driver and FFmpeg first. Then run the README sequence.

For CUDA speech: install the current PyTorch Windows CUDA wheel that explicitly supports Blackwell (CUDA 12.8+ expected for sm_120), verify `python -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name(0), torch.cuda.get_device_capability())"`, then install faster-whisper in the same environment. Consult faster-whisper’s release documentation for the matching CTranslate2/cuDNN package set—this repository intentionally does not invent a version pairing.

The setup script does not silently install CUDA, Unreal, ACE, or GPU drivers because they are vendor-managed, version-sensitive and may require licensing/login. `diagnostics.ps1` surfaces missing commands and live API/GPU status.
