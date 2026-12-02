# Local voice cloning

Run the Windows setup and model verification steps in the [README](../README.md). Alteris uses the official Qwen3-TTS 12Hz 0.6B Base model, the pinned Qwen package, and PyTorch CUDA. On Windows the tested path uses the CUDA 12.8 wheel and SDPA. It passes in-memory audio into Qwen, so the upstream optional SoX warning does not prevent this workflow.

In Profile Studio, record explicit voice permission. Upload or record clear speech, then choose the prepared voice reference. When you select video, Alteris extracts audio with FFmpeg libraries, trims leading and trailing quiet audio from the most usable section, and transcribes the result with Whisper. Correct the transcript in the Voice tab before generating a preview.

Generate a sample, listen, and approve it. Choose Voice-only, Performance or Cinematic mode and start a call to hear approved cloned speech. Selecting a different reference, generating another preview, or clearing consent invalidates approval.

Voice generation uses one selected reference per profile. Qwen caches the loaded model and last voice prompt. Inference is incremental by sentence or long phrase. Measured speed and current limits are in the [README](../README.md#validation).

## Local model selection

The default Qwen3-TTS Base 0.6B and optional Base 1.7B clone an approved reference. Both accept speaker audio and optionally its transcript. Choose an expressive recording of the authorized speaker to condition the clone. The Base API has no instruction input. Pitch, speed and gain are waveform processing. Temperature, top P, top K and repetition penalty affect sampling.

Run `.\scripts\download-models.ps1 -AdvancedVoices` after setup to install the pinned Apache-2.0 Qwen 1.7B Base and VoiceDesign checkpoints. Voice Studio reads installed weight files independently of Ollama. Only one Qwen checkpoint and its speaker prompt are cached at a time. In Voice Studio, choose a clone model and save its controls to use them in calls with this profile on this browser.

VoiceDesign creates an original voice from the written direction and selected language. Its delivery presets populate the instruction sent to the model. Long scripts generate independent segments that can differ in identity. The four latest script renders can be played, compared and downloaded during the session. Elapsed time includes synthesis, transport and local assembly. Windows CUDA inference and listening comparisons for these optional checkpoints still require target validation.

[Upstream models, supported languages and API examples](https://github.com/QwenLM/Qwen3-TTS)

## Expressive recordings for a cloned speaker

In Manage profile voices, upload audio or a video of the same authorized speaker. Select the prepared speech as the voice reference, generate a preview, label the delivery heard in the recording, and approve it. Repeat with another recording. Selecting a new default keeps earlier approved deliveries. In Voice Studio choose a recorded delivery and listen to its original sample alongside the generated WAV. The clone engine conditions on that sample and transcript. Similarity and emotional transfer depend on the material. Directiveness and intensity are not calibrated parameters of this model. Revoking voice consent clears all delivery approvals.
