# Voice cloning

Use 2–5 minutes of clean, authorized mono WAV/FLAC audio, quiet room, consistent microphone, minimal clipping. Create a profile with consent, upload its reference and transcript, then inspect the locally stored result before approving it. Keep consent and approvals with the profile.

Alteris uses zero-shot conditioning as the intended first workflow—not training. The Qwen3-TTS adapter is intentionally disabled until the exact official Qwen3-TTS release and API are confirmed on the target PC; enabling an unverified import would be fake functionality. After pinning that release, implement the documented `QwenTTSEngine.synthesize` call and validate generated previews before marking a profile voice-approved.
