import pytest
from pydantic import ValidationError

from app.engines.tts.tuning import VoiceTuning, render_wave


def test_pitch_speed_and_volume_are_in_the_exported_pcm():
    np = pytest.importorskip('numpy')
    pytest.importorskip('av')
    rate = 24_000
    time = np.arange(rate * 2) / rate
    original = (.1 * np.sin(2 * np.pi * 440 * time)).astype(np.float32)
    rendered = render_wave(original, rate, VoiceTuning(speed=1.2, pitch=4, volume_db=3))
    frequency = np.argmax(abs(np.fft.rfft(rendered))) * rate / len(rendered)
    assert len(rendered) / rate == pytest.approx(2 / 1.2, abs=.05)
    assert frequency == pytest.approx(440 * 2 ** (4 / 12), abs=3)
    assert np.max(abs(rendered)) == pytest.approx(.1 * 10 ** (3 / 20), abs=.009)


def test_tuning_rejects_out_of_range_parameters():
    with pytest.raises(ValidationError):
        VoiceTuning(pitch=12, speed=.1, temperature=3)


def test_internal_pause_limit_preserves_spoken_sections():
    np = pytest.importorskip("numpy")
    from app.engines.tts.tuning import limit_pauses

    rate = 16000
    speaking = np.full(rate, .2, dtype=np.float32)
    silence = np.zeros(2 * rate, dtype=np.float32)
    original = np.concatenate((speaking, silence, speaking))
    edited = limit_pauses(original, rate, 750)
    assert len(edited) == 2 * rate + 12000
    assert np.array_equal(edited[:rate], speaking)
    assert np.array_equal(edited[-rate:], speaking)


def test_supported_emoji_are_read_in_profile_language():
    from app.api.voice import normalize_speech

    output = normalize_speech("Ciao 👋, come stai?", "it")
    assert output != normalize_speech("Ciao 👋, come stai?", "en")
    assert "👋" not in output and output.endswith("come stai?")
