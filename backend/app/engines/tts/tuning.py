from fractions import Fraction
from typing import Literal

from pydantic import BaseModel, Field


from app.engines.tts.catalog import CloneModel


Delivery = Literal["neutral", "calm", "angry", "happy", "sad", "excited", "worried", "friendly",
                   "confident", "serious", "sarcastic", "whispering", "energetic", "dramatic",
                   "narration", "professional", "conversational"]


class VoiceTuning(BaseModel):
    delivery: Delivery | None = None
    model: CloneModel = "base-0.6b"
    exaggeration: float = Field(default=.5, ge=0, le=1)
    guidance: float = Field(default=.5, ge=0, le=1)
    speed: float = Field(default=1, ge=.65, le=1.6)
    pitch: float = Field(default=0, ge=-6, le=6)
    volume_db: float = Field(default=0, ge=-12, le=6)
    temperature: float = Field(default=.9, ge=.4, le=1.3)
    top_p: float = Field(default=1, ge=.65, le=1)
    top_k: int = Field(default=50, ge=10, le=100)
    repetition_penalty: float = Field(default=1.05, ge=1, le=1.2)

    def generation(self):
        return {
            'temperature': self.temperature,
            'top_p': self.top_p,
            'top_k': self.top_k,
            'repetition_penalty': self.repetition_penalty,
        }


def render_wave(samples, rate, tuning: VoiceTuning):
    import numpy as np

    if tuning.pitch or tuning.speed != 1:
        import av

        waveform = np.ascontiguousarray(samples, dtype=np.float32).reshape(1, -1)
        time_base = Fraction(1, rate)
        graph = av.filter.Graph()
        node = graph.add_abuffer(sample_rate=rate, format='flt', layout='mono', time_base=time_base)
        pitch_rate = round(rate * 2 ** (tuning.pitch / 12))
        if pitch_rate != rate:
            rate_node = graph.add('asetrate', str(pitch_rate))
            resample = graph.add('aresample', str(rate))
            node.link_to(rate_node)
            rate_node.link_to(resample)
            node = resample

        tempo = tuning.speed * rate / pitch_rate
        while tempo < .5:
            step = graph.add('atempo', '.5')
            node.link_to(step)
            node = step
            tempo *= 2
        if abs(tempo - 1) > 1e-6:
            step = graph.add('atempo', f'{tempo:.8f}')
            node.link_to(step)
            node = step
        node.link_to(graph.add('abuffersink'))
        graph.configure()

        frame = av.AudioFrame.from_ndarray(waveform, format='flt', layout='mono')
        frame.sample_rate, frame.time_base, frame.pts = rate, time_base, 0
        graph.push(frame)
        graph.push(None)
        frames = []
        while True:
            try:
                frames.append(graph.pull().to_ndarray().reshape(-1))
            except av.error.EOFError:
                break
        if not frames:
            raise RuntimeError('The processed audio is too short to export.')
        samples = np.concatenate(frames)
    return np.clip(samples * 10 ** (tuning.volume_db / 20), -1, 1)
