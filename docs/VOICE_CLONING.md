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

## Chatterbox Multilingual v2

Install Python 3.14 alongside the existing Python 3.12 environment. Then run `.\scripts\install-chatterbox.ps1` from the repository and restart Alteris. This installs the official Chatterbox 0.1.7 package in its own local environment with PyTorch 2.9.1 CUDA 12.8 and downloads approximately 3.2 GB of pinned MIT-licensed model files. Setup needs access to the package and model registries. The inference worker uses local weights and sets offline mode for Hugging Face model access.

Select **Chatterbox Multilingual v2** in Voice Studio to clone the approved reference in Italian, English or another supported language. The engine's native **Emotion intensity** adjusts exaggeration and **Generation guidance** maps directly to its CFG parameter. The recorded delivery setting chooses the conditioning sample. **Voice direction** remains a VoiceDesign feature. To use the clone engine in calls, save the profile's clone settings in Voice Studio. Alteris unloads the other voice engine when switching families.

The API dispatch and dependency resolution can be checked in the cloud. Audio quality, GPU memory, and inference latency need Windows RTX 5090 validation.

[Chatterbox source and license](https://github.com/resemble-ai/chatterbox) · [Installed model release](https://huggingface.co/ResembleAI/chatterbox/tree/5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18)

Settings → Models can install and remove the two optional Qwen 1.7B checkpoints. Installation downloads pinned files, displays measured byte progress and verifies checksums before publishing the local model directory. Use Cancel to discard an incomplete download. Chatterbox's separate Python and CUDA environment is installed through its PowerShell script.

Choose **Let the conversation model choose an approved delivery** to use an authorized expressive reference selected for the reply. Save the settings to use this option in calls. If the conversation model does not name one of the approved deliveries, Alteris uses the selected recording. The delivery tag is kept out of the conversation history. The Standard avatar and compatible Unreal morph targets use the same delivery for their expression.

The optional **Maximum internal silence** control shortens long, quiet stretches within generated clips. Zero uses the original pauses. Spoken emoji names use the profile language when a translation is available. Voice shortcuts and punctuation remain in the conversation transcript. In Diagnostics, recording end to first audio measures transcription, response generation and playback when automatic sending is enabled. The measurement begins when microphone recording finishes.

## Written direction with an approved reference

Install Qwen VoiceDesign 1.7B in Settings → Models. Then run \`.\scripts\install-chatterbox.ps1 -VoiceConversion\` and restart Alteris. Voice conversion adds about 1.06 GB of verified weights. Select an approved reference and Chatterbox in Voice Studio, enable **Apply written direction through voice conversion**, and enter the direction. Each segment uses the Qwen VoiceDesign API to generate a performance and the Chatterbox VC API to condition conversion on the chosen speaker. The two CUDA models run in sequence. Voice similarity and retention of the directed intonation depend on the input and conversion. This option is available for script rendering, where the additional latency is easier to manage.
