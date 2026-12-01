[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port = 3010, [ValidateRange(1024,65535)][int]$ApiPort = 8011,
      [switch]$NoBrowser, [switch]$App)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-common.ps1')
if ($Port -eq $ApiPort) { throw 'Use distinct frontend and backend ports.' }
Assert-AlterisPort $Port
Assert-AlterisPort $ApiPort
$python = Join-Path $AlterisRoot '.venv\Scripts\python.exe'
$vite = Join-Path $AlterisRoot 'frontend\node_modules\vite\bin\vite.js'
if (!(Test-Path $python) -or !(Test-Path $vite)) { throw 'Run setup.ps1 first.' }
$node = Find-AlterisNode
$log = Join-Path $AlterisRoot 'logs'
New-Item -ItemType Directory -Force $log | Out-Null
$url = "http://127.0.0.1:$Port"
if (!$env:DATA_DIR) { $env:DATA_DIR = '../data/development' }
$env:ALTERIS_DEV_API_PORT = "$ApiPort"
$env:ALLOWED_ORIGINS = "$url,http://localhost:$Port"
$apiArguments = @('-m','uvicorn','app.main:app','--host','127.0.0.1','--port',"$ApiPort",'--no-proxy-headers','--no-access-log')
$api = Start-AlterisProcess $python (Join-Path $AlterisRoot 'backend') $apiArguments (Join-Path $log "$Port-api")
$ui = $null
$owner = $null
try {
    Wait-AlterisReady "http://127.0.0.1:$ApiPort/openapi.json" $api
    $owner = (Get-NetTCPConnection -State Listen -LocalPort $ApiPort -LocalAddress '127.0.0.1' | Select-Object -First 1).OwningProcess
    $uiArguments = @('node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',"$Port",'--strictPort','--bypass-lock')
    $ui = Start-AlterisProcess $node (Join-Path $AlterisRoot 'frontend') $uiArguments (Join-Path $log "$Port-ui")
    Wait-AlterisReady "$url/api/v1/settings" $ui
    @{ processes = @((Get-AlterisIdentity $owner), (Get-AlterisIdentity $api.Id), (Get-AlterisIdentity $ui.Id)); port = $Port } |
        ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Get-AlterisRecord $Port) -Encoding UTF8
} catch {
    if ($ui) { Stop-AlterisIdentity (Get-AlterisIdentity $ui.Id) }
    if ($owner) { Stop-AlterisIdentity (Get-AlterisIdentity $owner) }
    Stop-AlterisIdentity (Get-AlterisIdentity $api.Id)
    throw
}
Write-Host "Alteris development is running at $url"
if (!$NoBrowser) { Open-AlterisWindow $url $App }
