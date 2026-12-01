[CmdletBinding()]
param([switch]$SkipAI)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (git -C $root status --porcelain) { throw 'The checkout has local changes. Commit or save them before updating.' }
git -C $root pull --ff-only
if ($LASTEXITCODE) { throw 'Git could not fast-forward this checkout.' }
& (Join-Path $PSScriptRoot 'setup.ps1') -SkipAI:$SkipAI
