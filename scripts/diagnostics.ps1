[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port = 8010)

$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root '.venv\Scripts\python.exe'
if (Test-Path $python) {
    & $python -m pip check
    & $python -c 'import torch; print(torch.__version__, torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else "GPU unavailable")'
}
if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
    & nvidia-smi --query-gpu=name,driver_version,temperature.gpu,utilization.gpu,memory.used,memory.total --format=csv
}
try { Invoke-RestMethod "http://127.0.0.1:$Port/api/v1/diagnostics" -TimeoutSec 10 | ConvertTo-Json -Depth 6 }
catch { Write-Warning "Alteris is not responding on port $Port." }
