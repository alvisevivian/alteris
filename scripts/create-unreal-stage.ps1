[CmdletBinding()]
param([Parameter(Mandatory)][string]$Character,
      [Parameter(Mandatory)][string]$Map,
      [string]$UnrealEngineRoot = "$env:ProgramFiles\Epic Games\UE_5.6")

$ErrorActionPreference = 'Stop'
if ($Map -notmatch '^/Game/([a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+$') { throw 'Enter a /Game map path.' }
if ($Character -notmatch '^/Game/([a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)?$') { throw 'Enter a skeletal mesh or Blueprint asset path under /Game.' }
$root = Split-Path $PSScriptRoot -Parent
$engine = Join-Path $UnrealEngineRoot 'Engine'
$version = Get-Content -Raw (Join-Path $engine 'Build\Build.version') | ConvertFrom-Json
if ($version.MajorVersion -ne 5 -or $version.MinorVersion -ne 6) { throw 'Use an Unreal Engine 5.6 installation.' }
$previousSource = $env:ALTERIS_STAGE_SOURCE
$previousLevel = $env:ALTERIS_STAGE_LEVEL
$previousResult = $env:ALTERIS_STAGE_RESULT
$result = Join-Path ([System.IO.Path]::GetTempPath()) ("alteris-stage-" + [guid]::NewGuid() + ".json")
try {
    $env:ALTERIS_STAGE_SOURCE = $Character
    $env:ALTERIS_STAGE_LEVEL = $Map
    $env:ALTERIS_STAGE_RESULT = $result
    $editor = Join-Path $engine 'Binaries\Win64\UnrealEditor.exe'
    $project = Join-Path $root 'unreal\Alteris.uproject'
    $script = Join-Path $PSScriptRoot 'create-unreal-stage.py'
    & $editor $project "-ExecutePythonScript=$script" -unattended -nop4 -NoSound -stdout
    if ($LASTEXITCODE) { throw "Unreal Editor stage creation failed ($LASTEXITCODE)." }
    $file = Join-Path $root ('unreal\Content\' + $Map.Substring(6) + '.umap')
    if (!(Test-Path -LiteralPath $result) -or !(Test-Path -LiteralPath $file)) {
        throw 'Unreal Editor did not report a newly generated stage.'
    }
    $saved = Get-Content -Raw -LiteralPath $result | ConvertFrom-Json
    if ($saved.level -ne $Map -or $saved.character -ne $Character) { throw 'The Unreal stage manifest did not match the request.' }
    Write-Host "Saved $Map. Review the camera framing and package with build-unreal.ps1 -Package -Maps $Map."
} finally {
    $env:ALTERIS_STAGE_SOURCE = $previousSource
    $env:ALTERIS_STAGE_LEVEL = $previousLevel
    $env:ALTERIS_STAGE_RESULT = $previousResult
    Remove-Item -LiteralPath $result -ErrorAction SilentlyContinue
}
