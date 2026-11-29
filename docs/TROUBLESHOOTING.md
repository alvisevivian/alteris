# Troubleshooting

`degraded` is a real state, not a failure screen. If Ollama is down, run `ollama serve` or inspect the model name with `ollama list`. If port 3000/8000 is occupied, select another process or change config before starting. If GPU checks fail, update drivers and verify PyTorch/CUDA pairing. If TTS/A2F/Unreal is unavailable, use text (or voice once TTS has been validated); do not mark a profile complete.

Export only sanitized diagnostics: no conversation body, reference audio, model data or secrets belongs in a report.
