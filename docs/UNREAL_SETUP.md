# Unreal, ACE, and Pixel Streaming

Open `unreal/Alteris.uproject` with the UE version supported by the currently installed NVIDIA ACE/Audio2Face integration. Install those vendor-distributed plugins manually, add the licensed MetaHuman to `/Game`, and create `/Game/Maps/AlterisStage`. Run `scripts/build-unreal.ps1 -UnrealEngineRoot 'C:\Program Files\Epic Games\UE_5.x'`.

The included `AlterisBridge` module compiles as a narrow local plugin scaffold; it does not claim to implement a proprietary ACE interface. Bind its eventual endpoint to receive generated clip URLs plus `session_id` and `timeline_ms`, route audio into the ACE/A2F graph, then test blendshapes and Pixel Streaming using the UE version’s official Pixel Streaming guide. Record actual FPS and A/V offset.
