# Local face reconstruction

Use a well-lit, nearly frontal image of the person who authorized the profile. For video, pick one of the prepared frames or upload a different image. Reference screening ranks frames with lighting, detail and single-face visibility. More than one detectable face, a cropped face or a very small face can prevent reconstruction.

Record likeness permission in Profile Studio and select a face reference. In Avatar, generate the mesh, preview motion and approve it. Start a call in Performance or Cinematic to view the approved result. The Stage renders it in WebGL and changes mouth motion in response to played speech. Voice and facial approval are independent.

MediaPipe estimates facial geometry and depth, which Alteris persists as a textured mesh. The renderer drives blinks, eyes, head motion and mouth opening. It reconstructs a front-facing surface and cannot recover occluded geometry or synthesize new viewpoints. It does not depend on Unreal Engine. The Unreal bridge is an optional separate integration.

## Face Studio

Open Face Studio from the call toolbar. Select or create a profile, record authorization and add photos or camera/video references. Choose a prepared frame as the face reference. Generate a Standard face, compare the image and textured result, preview movement and approve it. Regeneration retains the previous assets in Saved Standard faces. Switching assets resets approval.

The inspector displays the actual triangulation and relative-depth landmarks. Use front, side, three-quarter, free orbit, pan, zoom and surface lighting. Rotating a front-facing reconstruction reveals its limited coverage. The undeformed capture texture is available in the frontal inspection view. Head and jaw width, chin length, nose width, eye spacing and lip fullness deform the lightweight mesh in real time. Undo or redo changes, reset to the original geometry, or save a new face variant and approve it. Original texture coordinates remain attached during deformation.

For a local multiview scan and the operator-prepared, rigged Unreal stage, see [Unreal setup](UNREAL_SETUP.md).

## Optional local lip sync

Run `.\scripts\install-lipsync.ps1` on Windows and restart Alteris to install Rhubarb Lip Sync 1.14.0. During calls the browser sends each generated speech clip to the local analyzer while playback starts. The resulting mouth-cue timings drive the lightweight avatar and the Cinematic jaw envelope when available. English uses PocketSphinx and Italian and other languages use Rhubarb's language-independent phonetic recognizer. Until analysis completes, the audio envelope drives the mouth. The approximation varies jaw opening and does not provide a complete viseme rig, tongue, or teeth animation.

[Upstream Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync/tree/v1.14.0)
