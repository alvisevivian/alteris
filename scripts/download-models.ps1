[CmdletBinding()]
param([string]$OllamaModel = 'qwen3.5:9b', [switch]$SkipOllama, [switch]$AdvancedVoices)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$python = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path $python)) { throw 'Run setup.ps1 first.' }
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'
$options = @()
if ($AdvancedVoices) { $options += '--advanced-voices' }
& $python (Join-Path $PSScriptRoot 'download-models.py') @options
if ($LASTEXITCODE) { throw 'Required model verification or download failed. Re-run this script to retry.' }
if (!$SkipOllama) {
    $installed = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 5
    if ($installed.models.name -notcontains $OllamaModel) {
        $ollama = Get-Command ollama.exe -ErrorAction SilentlyContinue
        $exe = if ($ollama) { $ollama.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }
        if (!(Test-Path -LiteralPath $exe)) { throw 'The Ollama CLI is unavailable. Use Models in Alteris to download a tag.' }
        & $exe pull $OllamaModel
        if ($LASTEXITCODE) { throw "Ollama could not download $OllamaModel." }
    } else { Write-Host "$OllamaModel is already installed." }
}
