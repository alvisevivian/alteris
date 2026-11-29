[CmdletBinding(DefaultParameterSetName='Browser')]param(
    [Parameter(ParameterSetName='Headless')][switch]$NoBrowser,
    [Parameter(ParameterSetName='App')][switch]$App
)
$ErrorActionPreference='Stop';$root=Split-Path $PSScriptRoot -Parent;Set-Location $root
if(-not(Test-Path .venv\Scripts\python.exe)){throw 'Run .\scripts\setup.ps1 first.'}; if(-not(Test-Path frontend\node_modules)){throw 'Run .\scripts\setup.ps1 first.'}
if(-not(Get-Command ollama -ErrorAction SilentlyContinue)){Write-Warning 'Ollama unavailable: UI will honestly show degraded mode.'}
if($App){
    $edge = @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) |
        Where-Object { $_ } |
        ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } |
        Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if(-not $edge){throw 'Microsoft Edge is required for -App. Run start.ps1 for a regular browser window.'}
}
foreach ($port in 3000,8000){
    if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){
        throw "Port $port is in use. If Alteris is running, open http://127.0.0.1:3000 directly."
    }
}
$api=Start-Process .\.venv\Scripts\python.exe -ArgumentList '-m','uvicorn','app.main:app','--app-dir','backend','--host','127.0.0.1','--port','8000' -PassThru -RedirectStandardOutput logs\api.out.log -RedirectStandardError logs\api.err.log
$ui=Start-Process npm.cmd -WorkingDirectory frontend -ArgumentList 'run','dev' -PassThru -RedirectStandardOutput (Join-Path $root 'logs\ui.out.log') -RedirectStandardError (Join-Path $root 'logs\ui.err.log')
@{api=$api.Id;ui=$ui.Id;started=(Get-Date).ToString('o')}|ConvertTo-Json|Set-Content logs\processes.json
$url='http://127.0.0.1:3000'
if(-not $NoBrowser){
    $deadline=(Get-Date).AddSeconds(30)
    do{
        if($ui.HasExited){throw 'Frontend exited. Check logs\ui.err.log and run scripts\stop.ps1.'}
        try{$ready=(Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).StatusCode -eq 200}
        catch{$ready=$false}
        if(-not $ready){Start-Sleep -Milliseconds 250}
    }while(-not $ready -and (Get-Date) -lt $deadline)
    if(-not $ready){throw 'Frontend did not respond. Check logs\ui.err.log and run scripts\stop.ps1.'}
    if($App){Start-Process -FilePath $edge -ArgumentList "--app=$url"}
    else{Start-Process $url}
}
Write-Host 'Alteris started. Use .\scripts\stop.ps1 to stop it.'
