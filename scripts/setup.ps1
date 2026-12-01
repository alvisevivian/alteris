[CmdletBinding()]
param([switch]$SkipNode, [switch]$SkipAI)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-common.ps1')
$venv = Join-Path $AlterisRoot '.venv'
$python = Join-Path $venv 'Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) {
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($launcher) { & $launcher.Source -3.12 -m venv $venv }
    else {
        $base = Get-Command python.exe -ErrorAction Stop
        & $base.Source -m venv $venv
    }
    if ($LASTEXITCODE) { throw 'Could not create the virtual environment. Install Python 3.12 for the current user.' }
}
& $python -c 'import sys; assert sys.version_info[:2] == (3,12), sys.version'
if ($LASTEXITCODE) { throw 'Alteris uses Python 3.12 on Windows.' }
& $python -m pip install -e ((Join-Path $AlterisRoot 'backend') + '[dev]')
if ($LASTEXITCODE) { throw 'Backend package installation failed.' }
if (!$SkipAI) { & (Join-Path $PSScriptRoot 'install-runtime.ps1') }
if (!$SkipNode) {
    $node = Find-AlterisNode
    $npm = Join-Path (Split-Path $node -Parent) 'npm.cmd'
    Push-Location (Join-Path $AlterisRoot 'frontend')
    try {
        $env:Path = (Split-Path $node -Parent) + ';' + $env:Path
        & $npm ci
        if ($LASTEXITCODE) { throw 'Frontend dependency installation failed.' }
    } finally { Pop-Location }
}
foreach ($name in 'data','models','logs') { New-Item -ItemType Directory -Force (Join-Path $AlterisRoot $name) | Out-Null }
Write-Host 'Setup complete. Run scripts\download-models.ps1 next.'
