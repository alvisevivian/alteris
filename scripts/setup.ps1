[CmdletBinding()]param([switch]$SkipNode)
$ErrorActionPreference='Stop'; $root=Split-Path $PSScriptRoot -Parent; Set-Location $root
function Require-Cmd($Name,$Hint){if(-not(Get-Command $Name -ErrorAction SilentlyContinue)){throw "$Name is required. $Hint"}}
Require-Cmd git 'Install Git for Windows.'; Require-Cmd py 'Install Python 3.11 or 3.12.'
$py=& py -3.12 -c "import sys;print(sys.executable)" 2>$null;if(-not $py){$py=& py -3.11 -c "import sys;print(sys.executable)"};if(-not $py){throw 'Python 3.11/3.12 not found.'}
& $py -m venv .venv; & .\.venv\Scripts\python.exe -m pip install --upgrade pip; & .\.venv\Scripts\pip.exe install -e '.\backend[dev]'
if(-not $SkipNode){Require-Cmd npm 'Install current Node.js LTS.'; Push-Location frontend; npm install; Pop-Location}
New-Item -ItemType Directory -Force data,models,logs | Out-Null
Write-Host 'Base setup complete. Run .\scripts\download-models.ps1, then .\scripts\diagnostics.ps1.' -ForegroundColor Green
