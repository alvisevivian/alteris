# Prepare and validate a Cinematic stage

Cinematic is an opt-in Windows integration for a locally cooked character and map. The target is Unreal Engine 5.6 Win64, the matching MetaHuman Creator and Animator plugins, Creator Core Data, and the Visual Studio 2022 C++ game development toolchain recommended by Epic for that engine. Enable any runtime plugins required by the assembled character. Standard and Voice Studio have no Unreal dependency. This repository distributes source only. The plugin, character assets, packaging, camera framing and throughput require testing on the target computer.

## Capture and character authoring

1. Obtain likeness authorization. Capture the subject with diffuse light, neutral expression, open eyes and overlapping front, oblique and side views. Use a synchronized multiview rig for a moving subject. A still subject and moving camera can work for photogrammetry. RGB video frames can be inputs to a scan if camera motion, exposure and subject stability allow correspondence. Repeated front views contribute little depth information.
2. Reconstruct a local textured head mesh from the photographs. Inspect holes, eyelids, lips and ears and remove background geometry. Preserve the source photographs, albedo and UVs. Alternatively, ingest a supported depth capture through Capture Manager in Live Link Hub and use the Identity footage workflow. A single ordinary RGB photograph omits hidden geometry. Standard uses this input for a textured approximation.
3. In Unreal Editor import the scan as a Static Mesh. Create a MetaHuman Identity from it, promote a frontal neutral frame, track and inspect the markers, correct their placement and run Identity Solve. For UE 5.6 use **Auto-Rig MetaHuman Identity**, then **Conform from Identity** in a MetaHuman Character asset. Auto-rig submits the template to Epic's backend and requires connectivity and Epic access. Obtain separate permission for that transfer. For strictly offline work, use an already authorized, rigged asset prepared for local use. Alteris never initiates the submission.
4. Inspect the conform against capture views. Identity fitting transfers shape to compatible topology. Eyes, teeth, skin materials, grooms and texture sets require authoring or selection. Scan albedo needs compatible UV transfer and color matching. An ordinary RGB capture does not directly measure roughness, normal detail or subsurface scattering. Assemble the character with the target quality settings and inspect its skeleton, DNA/RigLogic and animated pose in Editor. Retain the source asset for future edits.
5. Create one map per approved character under /Game/Maps. Place the assembled skeletal character with actor tag **AlterisSubject**, exactly once. Place a camera facing it with Auto Activate for Player 0 and configure lighting. Verify the camera in standalone play. The packaged runtime selects the cooked map associated with the Alteris profile. It can animate a mesh that actually exposes a jawOpen morph using the browser audio envelope. A standard MetaHuman DNA rig needs authored animation for richer facial movement. This preview does not drive MetaHuman Animator or ACE.

[Mesh to MetaHuman from mesh](https://dev.epicgames.com/documentation/en-us/metahuman/from-mesh) · [Identity from capture footage](https://dev.epicgames.com/documentation/en-us/metahuman/from-video-footage) · [MetaHuman licensing](https://www.metahuman.com/en-US/license)

## Generate a stage around a prepared character

After importing the offline rig or assembling a MetaHuman, copy the asset path from Unreal's Content Browser. Close any existing editor for this checkout, then use the stage authoring script. For example, replace the character path below with the path to your asset.

~~~powershell
.\scripts\create-unreal-stage.ps1 -Character /Game/Characters/BP_ApprovedCharacter -Map /Game/Maps/AlterisStage
~~~

The script creates a level, places the character, assigns the AlterisSubject tag and adds a Player 0 camera, focus point and two lights. It uses a head socket or bounds to frame the character. It assumes the character faces +X and leaves existing levels in place. Review the active camera if the imported rig faces another direction. Follow the optional NVIDIA Blueprint setup below to attach Audio2Face to a prepared actor.

## Package and bind on Windows

Run in PowerShell from the checkout after saving the level. Replace the example map and select the intended profile from the printed list. The launcher defaults to the standard UE_5.6 installation. Pass -UnrealEngineRoot for another installation.

~~~powershell
.\scripts\build-unreal.ps1 -Package -Maps /Game/Maps/AlterisStage
Invoke-RestMethod http://127.0.0.1:8010/api/v1/profiles | Select-Object id,name,consent_likeness
$profile = Read-Host 'Profile UUID for the approved character'
$binary = Get-ChildItem .\data\unreal-build -Recurse -Filter Alteris.exe | Where-Object { $_.Directory.Name -eq 'Win64' } | Select-Object -First 1
.\scripts\bind-unreal.ps1 -ProfileId $profile -Map /Game/Maps/AlterisStage -Executable $binary.FullName
~~~

Use the production data directory, or pass -DataDirectory for a separate development database. Cook all registered maps together with -Maps. Run bind-unreal.ps1 once per map and pass -Name to give each stage a display name. Legacy single-map bindings remain valid. Face Studio can switch between registered maps during preview and saves the selection as the browser default for that profile. The call viewport offers a per-session selection before starting. The runtime travels to another cooked map inside the active preview session. Binding records an operator-approved mapping. Verify the subject visually before using it. Refresh the workspace after binding.

## Target acceptance

Open Face Studio, select the profile, open Avatar, then Preview cooked stage. Verify the correct actor, pose, skin, groom, camera and lighting. Close the preview before starting a call. Select Cinematic in the call mode selector. The backend launches the inner packaged executable, supplies the map and creates a private session directory. The browser connects through Epic Pixel Streaming 2 over WebRTC. The pinned Epic signalling and browser libraries install with the frontend dependencies. Node.js must be on the application PATH. The authenticated loopback signalling sockets close with the Unreal session. If a package lacks Pixel Streaming 2, the JPEG preview is available after a streaming error. Speech plays in the browser.

Switch profiles, interrupt speech and end the call. Verify process exit, frame cleanup and that a second viewer cannot acquire an occupied renderer. Close the browser during playback and verify lease expiry. Deliberately bind a missing map or remove the actor tag in a test package and verify the error. Test Standard again after stopping Unreal. Measure WebRTC frame rate and audio-to-animation timing on the target computer. The bridge maps Rhubarb cues, audio level and the active recorded delivery to supported morph targets. In Face Studio open Inspect Unreal stage to see the actual mesh components, material slot names, bone counts, and detected morph targets. Toggle a component to inspect the other layers. Select an expression or mouth shape to test its supported targets. Windows validation is required for playback and stage inspection. MetaHuman facial DNA and rigs need an animation blueprint or a plugin that drives their facial curves.

[Viewport capture API](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/FScreenshotRequest/RequestScreenshot) · [Image compression API](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/FImageUtils/CompressImage) · [Epic Pixel Streaming infrastructure](https://github.com/EpicGamesExt/PixelStreamingInfrastructure/tree/UE5.6)

## Local multiview reconstruction

Install the upstream Meshroom 2025.1.0 Windows distribution with the AliceVision photogrammetry plugin. Before launching Alteris, set the executable path in that PowerShell session.

~~~powershell
$env:ALTERIS_MESHROOM_BATCH = 'C:\Tools\Meshroom-2025.1.0\meshroom_batch.exe'
.\scripts\start.ps1 -App
~~~

In Face Studio, add photographs or video under References. In Avatar select the files under Multiview scan for Unreal and start reconstruction. Original JPEG/PNG files preserve image resolution and camera metadata. Other formats and video use the prepared JPEG views. Prefer dozens of overlapping original photos for a head. The backend runs the upstream photogrammetry pipeline, saves its graph and cache privately with the profile, and reports elapsed time, the process log, failure or cancellation. A successful job must produce a nonempty mesh. Inspect the published mesh and textures in the output directory shown by Face Studio. Follow the Identity steps above before cooking. Capture quality, full head coverage and CUDA support for the distributed AliceVision binaries require target validation. A successful process exit does not measure identity fidelity.

[Meshroom Windows release and CUDA requirements](https://github.com/alicevision/Meshroom/releases/tag/v2025.1.0) · [Pinned batch CLI](https://github.com/alicevision/Meshroom/blob/v2025.1.0/bin/meshroom_batch)

## Local Audio2Face speech and facial animation

Install NVIDIA ACE Unreal plugin 2.5 for UE 5.6 and one local provider. For example, install the Mark diffusion plugin and select provider **LocalA2F-Mark**. NVIDIA requires developer sign-in for these plugin downloads. Use the same MetaHuman face animation blueprint, Apply ACE Face Animations node, curve mapping, and ACE Audio Curve Source component described in NVIDIA's character animation guide.

Add **Alteris Speech Source** to the stage's AlterisSubject actor. Bind the following events in the actor Blueprint.

1. **On Speech Clip** supplies a clip ID and a local PCM WAV path. Save the ID in the actor, then invoke **Animate Character from Wav File Async** with this actor, the supplied WAV path and the explicit LocalA2F-Mark provider. On failure call **Report Speech Finished** with the corresponding ID and Succeeded false.
2. Connect the ACE Audio Curve Source's **On Animation Started** to **Report Speech Started** with the saved ID. Connect **On Animation Ended** to **Report Speech Finished** with the saved ID and Succeeded true.
3. Bind **On Speech Cancelled** to NVIDIA's **Stop Character** node. Clear the saved ID after stopping.

Build and bind the stage again. Start a Cinematic call, then click **Enable Unreal speech audio** once the viewport is playing. Alteris sends generated speech, waits for completion before sending the next clip, and requests cancellation when interrupted. The same Unreal audio stream carries the sound and rendered face to the browser. The browser voice player is used when the optional driver has not been enabled or when Unreal reports an error before speech starts. The stage must explicitly bind both events for this option to appear.

The capability is opt-in. The UE module, vendor plugin and rig wiring require target validation. Check that the selected provider is local before committing the stage to regular use.

[NVIDIA WAV input, local providers, and emotion support](https://docs.nvidia.com/ace/ace-unreal-plugin/2.5/ace-unreal-plugin-audio2face.html) · [NVIDIA MetaHuman animation setup and events](https://docs.nvidia.com/ace/ace-unreal-plugin/2.5/ace-unreal-plugin-animation.html)

## Import a scan directly from Face Studio

When a scan publishes a mesh and Unreal Editor 5.6 is installed, **Import mesh into Unreal project** starts the Python commandlet and shows its real status and log. It uses Unreal's Asset Import Task on the published OBJ or FBX, saving the imported mesh under /Game/AlterisScans for that profile and job. Close interactive editors for this checkout before importing so the commandlet can write its content. Use ALTERIS_UNREAL_ENGINE_ROOT when the Editor is installed outside the default UE_5.6 directory.

After import, open the asset in Unreal Editor and verify scale, orientation, materials and photos. The import operation keeps the original scan available. The next step in the Epic workflow is to create and solve the MetaHuman Identity from the imported mesh. Auto-Rig requires Epic access. For offline use, bind an authorized asset that already has a compatible rig.

## Local rig fitting without Epic Auto-Rig

Install Blender 4.3.2 and prepare an authorized .blend template with a rigged head mesh named **AlterisHead**. Give the vertices that should follow the scan a weighted group named **AlterisFaceFit**. Use a neutral pose, an armature modifier, a UV map, and shape keys with the face and expression names supported by the bridge. Include any eyes, hair, teeth and other mesh components that should travel with the rig. The template supplies the rig, UV layout and secondary geometry.

Before starting Alteris, set the paths and distance for the fit. Use the template's units. These are illustrative paths and a distance for a meter-scale template.

~~~powershell
$env:ALTERIS_BLENDER = 'C:\Program Files\Blender Foundation\Blender 4.3\blender.exe'
$env:ALTERIS_FACE_TEMPLATE = 'D:\AlterisAssets\face-template.blend'
$env:ALTERIS_FACE_FIT_DISTANCE = '.035'
.\scripts\start.ps1 -App
~~~

Align the neutral scan to the template. Blender imports the Meshroom OBJ with its standard OBJ axes. A scan on a different scale or in a different coordinate system needs an affine transform in alignment.json inside its scan job directory. Use a JSON object with matrix set to a row-major 4×4 array. The fit checks spatial correspondence for the weighted region and fails if fewer than half of those vertices match. A match count reports spatial coverage. Examine the result to judge likeness and expression quality.

In Face Studio, complete a scan and choose **Fit authorized local template**. Blender projects the weighted vertices onto the aligned scan, carries their offsets into the existing shape keys, exports the skinned mesh and transfers diffuse color to the template UV map. ALTERIS_FACE_BAKE_SIZE defaults to 2048. Set it to 0 for geometry-only fitting when the scan has no usable source material. After export choose **Import rigged character into Unreal** and place the imported skeletal mesh in the stage as described above. Cook and bind the map. Retaining a rig's vertex correspondence does not automatically produce a MetaHuman DNA asset. This path can use an independently licensed, pre-existing animation rig entirely locally.

Cloud validation used Blender 4.3.2 with synthetic geometry. The FBX re-import retained the armature, fitted offsets and a jaw shape key, and the diffuse bake produced a readable albedo PNG. Face likeness and Unreal's FBX import require testing with the authorized template and scan.

[Blender OBJ and FBX tools](https://docs.blender.org/manual/en/4.3/files/import_export.html) · [Unreal FBX morph target workflow](https://dev.epicgames.com/documentation/en-us/unreal-engine/fbx-morph-target-pipeline-in-unreal-engine)

## Stage controls and appearance

In the Unreal preview, Wireframe uses the viewport's show flag. Component toggles change visibility of actual mesh components on AlterisSubject. The inspector reports the imported material slot names and bone counts.

For camera controls, put an actor tagged **AlterisFaceFocus** at the position to orbit around. The preview camera must be the active Camera Actor for Player 0. For the brightness slider, use a movable light actor tagged **AlterisKeyLight**. Face Studio uses the authored camera and light as initial values.

Name an authored fitting morph **AlterisCustomize_Jaw_width**, for example, to offer a live slider for that morph. For color controls, author vector parameters named AlterisSkinTint, AlterisEyeTint or AlterisHairTint in the corresponding mesh materials and connect them to the appearance channels you want to expose. The editor displays only parameters the runtime discovers on the loaded stage. It can undo, redo, reset and save the adjustments per profile, stage and browser. The saved appearance is also applied when a call loads that stage. The WebRTC overlay measures decoded frames after playback begins.
