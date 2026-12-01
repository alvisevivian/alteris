$AlterisRoot = Split-Path $PSScriptRoot -Parent

function Find-AlterisNode {
    $path = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($path -and (Test-Path -LiteralPath (Join-Path (Split-Path $path.Source -Parent) 'npm.cmd'))) { return $path.Source }
    $folder = Join-Path $env:LOCALAPPDATA 'Programs\NodeJS'
    $file = Get-ChildItem -LiteralPath $folder -Filter 'node.exe' -File -Recurse -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($file) { return $file.FullName }
    throw 'Install Node.js for the current user or put node.exe on PATH.'
}

function Get-AlterisRecord([int]$Port) {
    return (Join-Path $AlterisRoot "logs\alteris-$Port.json")
}

function Get-AlterisIdentity([int]$ProcessId) {
    $process = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
    if (!$process) { return }
    return @{ pid = $process.Id; started = $process.StartTime.ToUniversalTime().Ticks; path = $process.Path }
}

function Stop-AlterisIdentity($Identity) {
    if (!$Identity) { return }
    $current = Get-AlterisIdentity $Identity.pid
    $started = $Identity.started -as [long]
    if (!$started) {
        $previousTime = $Identity.started -as [datetime]
        if (!$previousTime) { return }
        $started = $previousTime.ToUniversalTime().Ticks
    }
    if ($current -and $current.started -eq $started -and $current.path -eq $Identity.path) {
        Stop-Process -Id $current.pid -ErrorAction SilentlyContinue
    }
}

function Assert-AlterisPort([int]$Port) {
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    if ($listener) { throw "Port $Port is already in use. Choose another port or explicitly stop the owning Alteris instance." }
}

function Wait-AlterisReady([string]$Url, $Process) {
    $deadline = (Get-Date).AddSeconds(24)
    do {
        if ($Process.HasExited) { throw "Process $($Process.Id) exited. Check the matching files under logs." }
        try {
            if ((Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2).StatusCode -eq 200) { return }
        } catch { Start-Sleep -Milliseconds 250 }
    } while ((Get-Date) -lt $deadline)
    throw "Startup timed out waiting for $Url. Check the matching files under logs."
}

function Open-AlterisWindow([string]$Url, [bool]$App) {
    if (!$App) { Start-Process $Url; return }
    $edge = @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) |
        Where-Object { $_ } |
        ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } |
        Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (!$edge) { throw 'Microsoft Edge was not found. Open the reported URL in an installed browser.' }
    Start-Process -FilePath $edge -ArgumentList "--app=$Url"
}

function Start-AlterisProcess([string]$Exe, [string]$Working, [string[]]$Arguments, [string]$Log) {
    $options = @{
        FilePath = $Exe; WorkingDirectory = $Working; ArgumentList = $Arguments
        PassThru = $true; WindowStyle = 'Hidden'
        RedirectStandardOutput = "$Log.out.log"; RedirectStandardError = "$Log.err.log"
    }
    Start-Process @options
}
