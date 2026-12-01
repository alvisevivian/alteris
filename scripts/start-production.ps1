[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port = 8010, [switch]$SkipBuild, [switch]$NoBrowser, [switch]$App)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-common.ps1')
Assert-AlterisPort $Port
$python = Join-Path $AlterisRoot '.venv\Scripts\python.exe'
if (!(Test-Path $python)) { throw 'Run setup.ps1 first.' }
$frontend = Join-Path $AlterisRoot 'frontend'
$backend = Join-Path $AlterisRoot 'backend'
$log = Join-Path $AlterisRoot 'logs'
New-Item -ItemType Directory -Force $log | Out-Null
if (!$SkipBuild) {
    $node = Find-AlterisNode
    $env:Path = (Split-Path $node -Parent) + ';' + $env:Path
    Push-Location $frontend
    try {
        & (Join-Path (Split-Path $node -Parent) 'npm.cmd') run build
        if ($LASTEXITCODE) { throw 'The production frontend could not be built.' }
    } finally { Pop-Location }
}
if (!(Test-Path (Join-Path $frontend 'dist\index.html'))) { throw 'The compiled frontend is missing. Remove -SkipBuild.' }
$url = "http://127.0.0.1:$Port"
$arguments = @('-m','uvicorn','app.production:app','--host','127.0.0.1','--port',"$Port",'--no-proxy-headers','--no-access-log')
$api = Start-AlterisProcess $python $backend $arguments (Join-Path $log "$Port-api")
$owner = $null
try {
    Wait-AlterisReady "$url/" $api
    $owner = (Get-NetTCPConnection -State Listen -LocalPort $Port -LocalAddress '127.0.0.1' | Select-Object -First 1).OwningProcess
    @{ processes = @((Get-AlterisIdentity $owner), (Get-AlterisIdentity $api.Id)); port = $Port } |
        ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Get-AlterisRecord $Port) -Encoding UTF8
} catch {
    if ($owner) { Stop-AlterisIdentity (Get-AlterisIdentity $owner) }
    Stop-AlterisIdentity (Get-AlterisIdentity $api.Id)
    throw
}
Write-Host "Alteris is running at $url"
if (!$NoBrowser) { Open-AlterisWindow $url $App }
