[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) { throw 'Create the virtual environment with setup.ps1 first.' }

& $python -m pip install 'torch==2.8.0' 'torchaudio==2.8.0' --index-url https://download.pytorch.org/whl/cu128
if ($LASTEXITCODE) { throw 'CUDA PyTorch installation failed.' }
& $python -m pip install 'qwen-tts==0.1.1' 'faster-whisper==1.2.1' 'av==16.1.0' 'pillow-heif==1.9.0' 'mediapipe==0.10.35'
if ($LASTEXITCODE) { throw 'Speech or facial runtime installation failed.' }
& $python -m pip check
if ($LASTEXITCODE) { throw 'The installed package versions have a conflict.' }
& $python -c 'import torch; assert torch.cuda.is_available(); x=torch.ones((128,128), device="cuda", dtype=torch.bfloat16); assert (x@x)[0,0].item() == 128; print(torch.__version__, torch.cuda.get_device_name())'
if ($LASTEXITCODE) { throw 'CUDA inference failed. Run diagnostics.ps1 and check the NVIDIA driver.' }
