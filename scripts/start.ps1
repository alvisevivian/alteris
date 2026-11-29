[CmdletBinding()]param([switch]$NoBrowser)
$ErrorActionPreference='Stop';$root=Split-Path $PSScriptRoot -Parent;Set-Location $root
if(-not(Test-Path .venv\Scripts\python.exe)){throw 'Run .\scripts\setup.ps1 first.'}; if(-not(Test-Path frontend\node_modules)){throw 'Run .\scripts\setup.ps1 first.'}
if(-not(Get-Command ollama -ErrorAction SilentlyContinue)){Write-Warning 'Ollama unavailable: UI will honestly show degraded mode.'}
$api=Start-Process .\.venv\Scripts\python.exe -ArgumentList '-m','uvicorn','app.main:app','--app-dir','backend','--host','127.0.0.1','--port','8000' -PassThru -RedirectStandardOutput logs\api.out.log -RedirectStandardError logs\api.err.log
$ui=Start-Process npm.cmd -WorkingDirectory frontend -ArgumentList 'run','dev' -PassThru -RedirectStandardOutput ..\logs\ui.out.log -RedirectStandardError ..\logs\ui.err.log
@{api=$api.Id;ui=$ui.Id;started=(Get-Date).ToString('o')}|ConvertTo-Json|Set-Content logs\processes.json
if(-not $NoBrowser){Start-Process http://localhost:3000};Write-Host 'Alteris started. Use .\scripts\stop.ps1 to stop it.'
