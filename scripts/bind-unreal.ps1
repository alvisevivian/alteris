[CmdletBinding()]
param([Parameter(Mandatory)][Guid]$ProfileId, [Parameter(Mandatory)][string]$Map,
      [Parameter(Mandatory)][string]$Executable, [string]$DataDirectory)
$ErrorActionPreference = 'Stop'
if ($Map -notmatch '^/Game/([a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+$') { throw 'Enter a cooked /Game map path.' }
$binary = Get-Item -LiteralPath $Executable
if ($binary.Name -ine 'Alteris.exe' -or $binary.Directory.Name -ine 'Win64') { throw 'Select the inner Binaries\Win64\Alteris.exe.' }
if (!$DataDirectory) { $DataDirectory = Join-Path (Split-Path $PSScriptRoot -Parent) 'data' }
New-Item -ItemType Directory -Force $DataDirectory | Out-Null
$path = Join-Path $DataDirectory 'unreal-profiles.json'
$config = if (Test-Path $path) { Get-Content -Raw $path | ConvertFrom-Json } else {
    [PSCustomObject]@{executable=$binary.FullName; profiles=[PSCustomObject]@{}}
}
$config.executable = $binary.FullName
$config.profiles | Add-Member -NotePropertyName $ProfileId.ToString() -NotePropertyValue $Map -Force
$config | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 -LiteralPath "$path.tmp"
Move-Item -Force -LiteralPath "$path.tmp" -Destination $path
