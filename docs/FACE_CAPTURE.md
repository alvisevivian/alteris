# Local face reconstruction

Use a well-lit, nearly frontal image of the person who authorized the profile. For video, pick one of the prepared frames or upload a different image. Reference screening ranks frames with lighting, detail and single-face visibility. More than one detectable face, a cropped face or a very small face can prevent reconstruction.

Record likeness permission in Profile Studio and select a face reference. In Avatar, generate the mesh, preview motion and approve it. Start a call in Performance or Cinematic to view the approved result. The Stage renders it in WebGL and changes mouth motion in response to played speech. Voice and facial approval are independent.

MediaPipe estimates facial geometry and depth, which Alteris persists as a textured mesh. The renderer drives blinks, eyes, head motion and mouth opening. It reconstructs a front-facing surface and cannot recover occluded geometry or synthesize new viewpoints. It does not depend on Unreal Engine. The Unreal bridge is an optional separate integration.
