import threading
import time
from pathlib import Path


class LandmarkAvatar:
    def __init__(self, weights: Path):
        self.weights = weights
        self.lock = threading.Lock()
        self.detector = None

    def detect(self, image):
        import mediapipe as mp

        if not self.weights.is_file():
            raise RuntimeError("The Face Landmarker model is missing.")
        with self.lock:
            if self.detector is None:
                self.detector = mp.tasks.vision.FaceLandmarker.create_from_options(
                    mp.tasks.vision.FaceLandmarkerOptions(
                        base_options=mp.tasks.BaseOptions(model_asset_path=str(self.weights)),
                        num_faces=2, min_face_detection_confidence=0.65,
                    )
                )
            return self.detector.detect(image).face_landmarks

    def visibility(self, picture):
        import mediapipe as mp
        import numpy as np

        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(picture.convert('RGB')))
        faces = self.detect(image)
        if len(faces) != 1:
            return 0
        face = faces[0]
        left, right, nose = face[234].x, face[454].x, face[1].x
        width = abs(right - left)
        if width < .12:
            return 0
        symmetry = max(0, 1 - abs(nose - (left + right) / 2) * 3 / width)
        return round(min(1, width / .45) * symmetry, 2)

    def reconstruct(self, source: Path):
        import mediapipe as mp
        import numpy as np
        from scipy.spatial import Delaunay

        started = time.perf_counter()
        image = mp.Image.create_from_file(str(source))
        detected = self.detect(image)
        if not detected:
            raise ValueError("No clear face was detected. Choose a well-lit, front-facing frame.")
        if len(detected) != 1:
            raise ValueError("More than one face was detected. Crop the image to the authorized subject.")
        points = [(point.x, point.y, point.z) for point in detected[0]]
        if any(not (0 < x < 1 and 0 < y < 1) for x, y, _ in points):
            raise ValueError("The face is cropped. Choose a reference that shows the entire face.")
        width = max(x for x, _, _ in points) - min(x for x, _, _ in points)
        if width < .16:
            raise ValueError("The face is too small. Choose a closer reference.")
        points.extend((x, y, 0) for x, y in (
            (0, 0), (.5, 0), (1, 0), (1, .5), (1, 1), (.5, 1), (0, 1), (0, .5),
        ))
        triangles = Delaunay(np.array(points)[:, :2]).simplices.tolist()
        return {"points": [[round(value, 6) for value in point] for point in points],
                "triangles": triangles, "width": image.width, "height": image.height,
                "latency_ms": round((time.perf_counter() - started) * 1000)}
