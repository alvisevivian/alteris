[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port = 8010, [switch]$SkipBuild, [switch]$NoBrowser, [switch]$App)

& (Join-Path $PSScriptRoot 'start-production.ps1') @PSBoundParameters
