[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port = 8010)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'windows-common.ps1')
$record = Get-AlterisRecord $Port
if (!(Test-Path -LiteralPath $record)) {
    Write-Host "No Alteris instance was recorded on port $Port."
    return
}
$instance = Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
if ($instance.port -ne $Port) { throw 'The saved process record does not match the requested port.' }
foreach ($identity in $instance.processes) { Stop-AlterisIdentity $identity }
$deadline = (Get-Date).AddSeconds(5)
do {
    $listeners = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    if ($listeners) { Start-Sleep -Milliseconds 100 }
} while ($listeners -and (Get-Date) -lt $deadline)
if ($listeners) { throw "Port $Port is still occupied. No unrecorded process will be stopped." }
Remove-Item -LiteralPath $record
Write-Host "Stopped the Alteris instance recorded on port $Port."
