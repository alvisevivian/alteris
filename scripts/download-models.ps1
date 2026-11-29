[CmdletBinding()]param([string]$OllamaModel='qwen3.5:9b',[switch]$SkipOllama)
$ErrorActionPreference='Stop';if(-not $SkipOllama){if(-not(Get-Command ollama -ErrorAction SilentlyContinue)){throw 'Ollama is not installed. Install it from https://ollama.com/download/windows'};ollama pull $OllamaModel}
Write-Warning 'STT/TTS weights are deliberately not downloaded by this script until target-PC compatibility and the exact Qwen3-TTS official release API are confirmed. See docs/WINDOWS_SETUP.md.'
