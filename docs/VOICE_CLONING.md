# Local voice cloning

Run the Windows setup and model verification steps in the [README](../README.md). Alteris uses the official Qwen3-TTS 12Hz 0.6B Base model, the pinned Qwen package, and PyTorch CUDA. On Windows the tested path uses the CUDA 12.8 wheel and SDPA. It passes in-memory audio into Qwen, so the upstream optional SoX warning does not prevent this workflow.

In Profile Studio, record explicit voice permission. Upload or record clear speech, then choose the prepared voice reference. When you select video, Alteris extracts audio with FFmpeg libraries, trims leading and trailing quiet audio from the most usable section, and transcribes the result with Whisper. Correct the transcript in the Voice tab before generating a preview.

Generate a sample, listen, and approve it. Choose Voice-only, Performance or Cinematic mode and start a call to hear approved cloned speech. Selecting a different reference, generating another preview, or clearing consent invalidates approval.

Voice generation uses one selected reference per profile. Qwen caches the loaded model and last voice prompt. Inference is incremental by sentence or long phrase. Measured speed and current limits are in the [README](../README.md#validation).
