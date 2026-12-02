# Alteris technical audit

The original Cinematic mode increased browser render quality on the same MediaPipe asset. The Unreal module was an empty scaffold and the Windows command named a missing Editor target. Standard now retains that original browser pipeline with its own face editor. Cinematic starts a packaged Unreal 5.6 process and serves video through pinned Epic Pixel Streaming 2 signalling and the official frontend. The local browser and streamer handshakes have been exercised. Compiled Unreal rendering requires the target setup. [Unreal integration](UNREAL_SETUP.md)

## Reconstruction and animation choices

| Path | Inputs and output | Fit for Alteris |
| --- | --- | --- |
| Standard and MediaPipe | A clear RGB photo or selected video frame. Relative landmark depth, triangulation and a capture texture. | Runs on the CPU and renders in WebGL. Supports adjustable frontal geometry and preserves Standard when Unreal is unavailable. |
| Meshroom and Blender | Overlapping RGB views, with video frames possible where viewpoint, motion and detail are suitable. Produces a textured scan. Blender can fit the scan to an aligned, authorized skinned template. | Local option with explicit geometric correspondence. It keeps existing weights, morph targets and UVs, and can bake diffuse color. Template authoring, alignment and likeness review require an operator. |
| Mesh to MetaHuman | Static or skeletal mesh, or supported depth footage for the Identity workflow. | Conforms geometry in Editor, with the documented Epic Auto-Rig step using an external service. Character assembly, hair, eyes, skin materials and rig verification depend on the authoring workflow. |
| FLAME, DECA, EMOCA, MICA | Monocular image fitting and face parameter or mesh estimation. | Useful for research comparisons. Code, weights, datasets and geometry have distinct license terms. A separate topology transfer and facial rig would still be needed for Unreal. |
| LAM and Gaussian heads | Single image to an animatable Gaussian representation. | Uses a different representation and rendering stack. Exported Gaussians do not directly provide a native MetaHuman Character, editable material set, or RigLogic DNA. |

[MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) · [Meshroom 2025.1](https://github.com/alicevision/Meshroom/releases/tag/v2025.1.0) · [Epic Identity from mesh](https://dev.epicgames.com/documentation/en-us/metahuman/from-mesh) · [Epic Identity from video footage](https://dev.epicgames.com/documentation/en-us/metahuman/from-video-footage) · [FLAME](https://flame.is.tue.mpg.de/) · [DECA](https://github.com/YadiraF/DECA) · [EMOCA](https://github.com/radekd91/emoca) · [MICA](https://github.com/Zielon/MICA) · [LAM](https://github.com/aigc3d/LAM)

MetaHuman Animator and Live Link Face are documented paths for performance capture and facial animation. Depth capture for Identity and mono RGB performance capture address different steps. Alteris uses Rhubarb mouth timing for local lightweight animation and compatible rig morphs. A configured ACE Audio Curve Source and local Audio2Face provider can drive the Unreal face rig from the actual WAV and send synchronized Unreal audio. The ACE Blueprint event bindings and vendor artifacts are separate from the open-source application. [Epic real-time animation](https://dev.epicgames.com/documentation/en-us/metahuman/realtime-animation) · [NVIDIA Audio2Face Unreal 2.5](https://docs.nvidia.com/ace/ace-unreal-plugin/2.5/ace-unreal-plugin-audio2face.html) · [Epic Pixel Streaming](https://github.com/EpicGamesExt/PixelStreamingInfrastructure/tree/UE5.6)

## Voice choices

| Model | Supported operation | Direction and language |
| --- | --- | --- |
| Qwen Base 0.6B and 1.7B | Zero-shot authorized voice clone | English and Italian are supported. An expressive approved recording conditions delivery. Top K, Top P, temperature and repetition penalty control sampling. |
| Qwen VoiceDesign 1.7B | Create a voice from a written description | Supports written instructions and the Qwen language list. |
| Chatterbox Multilingual v2 | Zero-shot authorized voice clone | English and Italian are supported. Exaggeration and classifier-free guidance are native model controls. The installed 0.1.7 package uses the v2 checkpoint. |
| Qwen CustomVoice | Predefined speaker generation | Built-in speakers and model-dependent direction. |
| IndexTTS2 | Clone with separate emotion input | Useful for independent emotion conditioning. The upstream release targets Chinese and English. |
| CosyVoice | Clone, cross-lingual and instruction-conditioned generation depending on checkpoint | Review the release-specific language list and environment when selecting a checkpoint. |
| F5-TTS | Flow-matching reference-conditioned synthesis | The upstream pretrained models have noncommercial weight terms. |

The shipped clone models use their documented local inference APIs and only one voice family remains loaded at a time. Voice Studio distinguishes waveform controls from native model controls. Written clone direction in Voice Studio uses VoiceDesign to generate the performance and Chatterbox voice conversion to condition the result on the authorized reference. Speaker similarity and prosody retention depend on the two stages. Live calls can choose among approved recordings. Optional model training is outside the current application. Compare English and Italian quality, speaker similarity, end-to-first-audio latency and VRAM on the same authorized recordings. Published parameter counts and cloud software checks do not establish comparative quality or hardware throughput. [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) · [Chatterbox](https://github.com/resemble-ai/chatterbox) · [IndexTTS2](https://github.com/index-tts/index-tts) · [CosyVoice](https://github.com/FunAudioLLM/CosyVoice) · [F5-TTS](https://github.com/SWivid/F5-TTS)

[Windows installation](WINDOWS_SETUP.md) · [Voice installation and controls](VOICE_CLONING.md) · [Performance measurements](PERFORMANCE.md)
