[CmdletBinding()]
param([string]$UnrealEngineRoot = "$env:ProgramFiles\Epic Games\UE_5.6",
      [switch]$Package, [string[]]$Maps = @('/Game/Maps/AlterisStage'))

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$project = Join-Path $root 'unreal\Alteris.uproject'
$engine = Join-Path $UnrealEngineRoot 'Engine'
$version = Get-Content -Raw (Join-Path $engine 'Build\Build.version') | ConvertFrom-Json
if ($version.MajorVersion -ne 5 -or $version.MinorVersion -ne 6) { throw 'Install Unreal Engine 5.6 with Win64 support.' }
& (Join-Path $engine 'Build\BatchFiles\Build.bat') AlterisEditor Win64 Development $project -WaitMutex
if ($LASTEXITCODE) { throw "Editor build failed ($LASTEXITCODE)." }
if ($Package) {
    foreach ($map in $Maps) {
        if ($map -notmatch '^/Game/([a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+$') { throw "Invalid map path: $map" }
        $file = Join-Path $root ('unreal\Content\' + $map.Substring(6) + '.umap')
        if (!(Test-Path -LiteralPath $file)) { throw "Save the prepared character stage first: $file" }
    }
    $archive = Join-Path $root 'data\unreal-build'
    & (Join-Path $engine 'Build\BatchFiles\RunUAT.bat') BuildCookRun "-project=$project" -platform=Win64 -clientconfig=Development -build -cook "-map=$($Maps -join '+')" -stage -pak -archive "-archivedirectory=$archive" -nop4 -utf8output
    if ($LASTEXITCODE) { throw "Packaging failed ($LASTEXITCODE)." }
}
