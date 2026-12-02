[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$destination = Join-Path $root 'data\tools\rhubarb'
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) ("alteris-lipsync-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force $temporary | Out-Null
try {
    $archive = Join-Path $temporary 'rhubarb.zip'
    Invoke-WebRequest 'https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v1.14.0/Rhubarb-Lip-Sync-1.14.0-Windows.zip' -OutFile $archive
    $digest = (Get-FileHash -Algorithm SHA256 $archive).Hash.ToLowerInvariant()
    if ($digest -ne '62fa416a8d5e382a3828ee4bef358ce520d0b4cabdeaea75a7ac266d098d1fe3') { throw 'Lip-sync download checksum mismatch.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $temporary
    $source = Join-Path $temporary 'Rhubarb-Lip-Sync-1.14.0-Windows'
    if (!(Test-Path (Join-Path $source 'rhubarb.exe'))) { throw 'Lip-sync executable missing.' }
    New-Item -ItemType Directory -Force $destination | Out-Null
    Copy-Item -Recurse -Force (Join-Path $source '*') $destination
    Write-Host 'Rhubarb Lip Sync 1.14.0 installed. Restart Alteris.'
} finally {
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $temporary
}
