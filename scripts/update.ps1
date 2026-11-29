$root=Split-Path $PSScriptRoot -Parent;Set-Location $root;git pull --ff-only; .\scripts\setup.ps1
