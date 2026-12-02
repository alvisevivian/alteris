[CmdletBinding()]
param([switch]$VoiceConversion)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$main = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $main)) { throw 'Run setup.ps1 first.' }
$environment = Join-Path $root 'data\tools\chatterbox'
$python = Join-Path $environment 'Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) {
    $launcher = Get-Command py.exe -ErrorAction Stop
    & $launcher.Source -3.14 -m venv $environment
    if ($LASTEXITCODE) { throw 'Install Python 3.14 and rerun this script.' }
}
& $python -m pip install 'torch==2.9.1' 'torchaudio==2.9.1' --index-url https://download.pytorch.org/whl/cu128
if ($LASTEXITCODE) { throw 'Chatterbox CUDA setup failed.' }
& $python -m pip install 'chatterbox-tts==0.1.7' 's3tokenizer==0.3.0' 'resemble-perth==1.0.1' 'soundfile==0.13.1' 'torch==2.9.1+cu128' 'torchaudio==2.9.1+cu128'
if ($LASTEXITCODE) { throw 'Chatterbox dependency installation failed.' }
& $python -m pip check
if ($LASTEXITCODE) { throw 'Chatterbox dependency verification failed.' }
$modelArguments = @('--chatterbox')
if ($VoiceConversion) { $modelArguments += '--voice-conversion' }
& $main (Join-Path $PSScriptRoot 'download-models.py') @modelArguments
if ($LASTEXITCODE) { throw 'Chatterbox weights could not be verified. Rerun this script to retry.' }
& $python -c 'import torch; from chatterbox.mtl_tts import ChatterboxMultilingualTTS; assert torch.cuda.is_available(); print(torch.cuda.get_device_name(0))'
if ($LASTEXITCODE) { throw 'Chatterbox import or CUDA initialization failed.' }
Write-Host 'Chatterbox Multilingual is installed. Restart Alteris.'
