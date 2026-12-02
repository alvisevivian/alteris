import base64

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    monkeypatch.setenv("ALTERIS_LOG_DIR", str(tmp_path / "logs"))
    with TestClient(app, base_url="http://127.0.0.1") as session:
        yield session


def test_profiles_settings_and_history_persist(client):
    config = client.get("/api/v1/settings").json()
    config["theme"] = "light"
    assert client.put("/api/v1/settings", json=config).status_code == 200
    assert client.get("/api/v1/settings").json()["theme"] == "light"
    assert client.put('/api/v1/settings', json={**config, 'model': 'gpt-oss:120b-cloud'}).status_code == 422
    assert client.put('/api/v1/settings', json={**config, 'ollama_url': 'https://ollama.com'}).status_code == 422

    profile = client.post("/api/v1/profiles", json={"name": "Synthetic", "consent_voice": True}).json()
    assert profile["voice_consent_at"]
    endpoint = f"/api/v1/profiles/{profile['id']}"
    updated = client.put(endpoint, json={"name": "Edited", "personality": "Clear"}).json()
    assert updated["name"] == "Edited" and updated["voice_consent_at"] is None
    copied = client.post(endpoint + "/duplicate").json()
    assert copied["name"] == "Edited (copy)" and copied["personality"] == "Clear"
    thread = client.post(endpoint + "/conversations", json={}).json()
    assert client.get(f"/api/v1/conversations/{thread['id']}/messages").json() == []
    assert client.delete(endpoint).status_code == 204
    assert client.get(f"/api/v1/conversations/{thread['id']}/messages").status_code == 404


def test_private_origin_and_consent_are_enforced(client):
    assert client.get("/api/v1/profiles", headers={"Host": "holodeck.example"}).status_code == 403
    assert client.get("/api/v1/profiles", headers={"CF-Ray": "test"}).status_code == 403
    assert client.post("/api/v1/profiles", headers={"Origin": "https://example.test"}, json={"name": "Test"}).status_code == 403
    profile = client.post("/api/v1/profiles", json={"name": "Synthetic"}).json()
    root = f"/api/v1/profiles/{profile['id']}"
    assert client.post(root + "/speech", json={"text": "Test"}).status_code == 409
    assert client.post(root + "/avatar").status_code == 409
    assert client.post(root + "/media", files={"file": ("unknown.exe", b"test")}).status_code == 415


def test_remote_requires_authentication_and_same_origin(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    monkeypatch.setenv("ALTERIS_LOG_DIR", str(tmp_path / "logs"))
    monkeypatch.setenv("ALTERIS_REMOTE_HOST", "holodeck.example")
    monkeypatch.setenv("ALTERIS_REMOTE_PASSWORD", "a-test-password-with-20-chars")
    app.middleware_stack = None
    try:
        with TestClient(app, base_url="https://holodeck.example") as session:
            assert session.get("/api/v1/profiles").status_code == 401
            auth = base64.b64encode(b"alteris:a-test-password-with-20-chars").decode()
            headers = {"Authorization": "Basic " + auth, "CF-Ray": "test"}
            assert session.get("/api/v1/profiles", headers=headers).status_code == 200
            assert session.post("/api/v1/profiles", headers={**headers, "Origin": "https://bad.example"}, json={"name": "Test"}).status_code == 403
    finally:
        app.middleware_stack = None


def test_shared_login_uses_local_records_without_remote_deletion(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, 'data_dir', tmp_path / 'data')
    monkeypatch.setenv('ALTERIS_LOG_DIR', str(tmp_path / 'logs'))
    monkeypatch.setenv('ALTERIS_REMOTE_HOST', 'holodeck.example')
    monkeypatch.setenv('ALTERIS_REMOTE_USER', 'sample-user')
    monkeypatch.setenv('ALTERIS_REMOTE_PASSWORD', 'example')
    monkeypatch.setenv('ALTERIS_SHARED_LOGIN', '1')
    app.middleware_stack = None
    try:
        with TestClient(app, base_url='https://holodeck.example') as client:
            auth = 'Basic ' + base64.b64encode(b'sample-user:example').decode()
            remote = {'Authorization': auth, 'Origin': 'https://holodeck.example'}
            local = {'Host': '127.0.0.1'}
            assert client.get('/api/v1/access').status_code == 401
            assert client.get('/api/v1/access', headers=remote).json() == {'shared': True, 'host_controls': False}
            assert client.get('/api/v1/access', headers=local).json() == {'shared': True, 'host_controls': True}
            profile = client.post('/api/v1/profiles', headers=remote, json={'name': 'Shared synthetic'}).json()
            assert client.get('/api/v1/profiles', headers=local).json()[0]['id'] == profile['id']
            url = '/api/v1/profiles/' + profile['id']
            assert client.delete(url, headers=remote).status_code == 403
            assert client.get('/api/v1/runtime/logs', headers=remote).status_code == 403
            config = client.get('/api/v1/settings', headers=remote).json()
            assert client.put('/api/v1/settings', headers=remote, json={**config, 'ollama_url': 'http://127.0.0.1:8123'}).status_code == 403
            assert client.put('/api/v1/settings', headers=remote, json={**config, 'theme': 'light'}).status_code == 200
            assert client.get('/api/v1/settings', headers=local).json()['theme'] == 'light'
            assert client.delete(url, headers=local).status_code == 204
    finally:
        app.middleware_stack = None


def test_directed_speech_and_clone_routes_are_distinct(client, monkeypatch):
    import wave

    calls = []

    def synthesize(text, reference, transcript, language, output, tuning, direction):
        calls.append((reference, language, direction))
        with wave.open(str(output), "wb") as stream:
            stream.setparams((1, 2, 24000, 0, "NONE", ""))
            stream.writeframes(bytes(480))
        return {"audio_seconds": .01}

    monkeypatch.setattr(app.state.tts, "synthesize", synthesize)
    url = "/api/v1/voice-design/speech"
    assert client.post(url, json={"text": "Test", "direction": "   "}).status_code == 422
    response = client.post(url, json={"text": "Ciao", "direction": "Calm", "language": "it"})
    assert response.status_code == 200 and response.content.startswith(b"RIFF")
    assert calls == [(None, "it", "Calm")]
    assert not list(app.state.data_dir.glob("speech-*.wav"))
    assert set(client.get("/api/v1/voice-models").json()) == {"base-0.6b", "base-1.7b", "design-1.7b", "chatterbox"}


def test_saved_face_assets_keep_references_and_reset_approval(client):
    import json
    from uuid import uuid4

    profile = client.post("/api/v1/profiles", json={"name": "Synthetic", "consent_likeness": True}).json()
    root = f"/api/v1/profiles/{profile['id']}"
    folder = app.state.data_dir / "studio-media" / profile["id"]
    job = str(uuid4())
    (folder / job).mkdir(parents=True)
    (folder / job / "frame.jpg").touch()
    ids = [str(uuid4()), str(uuid4())]
    for asset in ids:
        (folder / f"avatar-{asset}.json").write_text(json.dumps({"texture": job + "/frame.jpg"}))
    assert {a["id"] for a in client.get(root + "/face-assets").json()} == set(ids)
    assert client.put(root + "/face-assets/" + ids[0]).json()["avatar_mesh_id"] == ids[0]
    assert client.post(root + "/avatar-approval").json()["face_approved"]
    assert not client.put(root + "/face-assets/" + ids[1]).json()["face_approved"]
    assert client.delete(root + "/face-assets/" + ids[1]).json()["avatar_mesh_id"] is None
    assert client.get(root + "/face-assets").json()[0]["id"] == ids[0]
    client.put(root, json={"name": "Synthetic", "consent_likeness": False})
    assert client.get(root + "/face-assets").json() == []
    assert client.put(root + "/face-assets/" + ids[0]).status_code == 404


def test_unreal_requires_consent_and_explicit_stage(client):
    profile = client.post("/api/v1/profiles", json={"name": "Synthetic"}).json()
    base = f"/api/v1/profiles/{profile['id']}"
    assert client.post(base + "/cinematic").status_code == 409
    client.put(base, json={"name": "Synthetic", "consent_likeness": True})
    assert not client.get(base + "/cinematic").json()["configured"]
    assert client.post(base + "/cinematic").status_code == 409
    assert client.post(base + "/cinematic/00000000-0000-0000-0000-000000000001/frame", json={"jaw": 2}).status_code == 422


def test_recorded_deliveries_use_the_approved_sample_and_clear_on_revocation(client, monkeypatch):
    import sqlite3
    from uuid import uuid4

    profile = client.post("/api/v1/profiles", json={"name": "Synthetic", "consent_voice": True}).json()
    key = profile["id"]
    root = f"/api/v1/profiles/{key}"
    samples = []
    calls = []

    def synthesize(text, source, transcript, language, output, tuning, direction):
        calls.append((source.parent.name, transcript))
        output.write_bytes(b"synthetic test audio")
        return {"audio_seconds": 1}

    monkeypatch.setattr(app.state.tts, "synthesize", synthesize)
    for delivery in ("happy", "calm"):
        asset = str(uuid4())
        samples.append(asset)
        folder = app.state.data_dir / "studio-media" / key / asset
        folder.mkdir(parents=True)
        (folder / "reference.wav").touch()
        with sqlite3.connect(app.state.db_path) as db:
            db.execute("UPDATE profiles SET voice_media_id=?,voice_preview_at=NULL WHERE id=?", (asset, key))
        assert client.post(root + "/voice-preview", json={"text": "Test", "transcript": delivery}).status_code == 200
        assert client.post(root + "/voice-approval", json={"delivery": delivery}).status_code == 200
    assert len(client.get(root + "/voice-styles").json()) == 2
    assert client.post(root + "/speech", json={"text": "Test", "tuning": {"delivery": "happy"}}).status_code == 200
    assert calls[-1] == (samples[0], "happy")
    assert client.post(root + "/speech", json={"text": "Test", "tuning": {"delivery": "angry"}}).status_code == 404
    assert client.post(root + "/speech", json={"text": "Test", "tuning": {"delivery": "invented"}}).status_code == 422
    client.put(root, json={"name": "Synthetic", "consent_voice": False})
    client.put(root, json={"name": "Synthetic", "consent_voice": True})
    assert client.get(root + "/voice-styles").json() == []
    assert client.post(root + "/voice-approval").status_code == 409


def test_scan_rejects_unconsented_or_cross_profile_sources(client):
    profile = client.post("/api/v1/profiles", json={"name": "Synthetic"}).json()
    base = f"/api/v1/profiles/{profile['id']}"
    assert client.get(base + "/scans").status_code == 409
    client.put(base, json={"name": "Synthetic", "consent_likeness": True})
    assert client.get(base + "/scans").json()["jobs"] == []
    r = client.post(base + "/scans", json={"media": ["00000000-0000-0000-0000-000000000001"]})
    assert r.status_code == 404


def test_revoking_likeness_stops_active_cinematic_session(client, monkeypatch):
    profile = client.post("/api/v1/profiles", json={"name": "Synthetic", "consent_likeness": True}).json()
    key = profile["id"]
    runtime = app.state.cinematic
    runtime.session = (key, "session-token")
    stopped = []

    async def stop(session=None):
        stopped.append(session)
        runtime.session = None

    monkeypatch.setattr(runtime, "stop", stop)
    response = client.put(f"/api/v1/profiles/{key}", json={"name": "Synthetic", "consent_likeness": False})
    assert response.status_code == 200
    assert stopped == [(key, "session-token")]


def test_local_model_inventory_is_available_when_ollama_is_offline(client, monkeypatch):
    import httpx

    async def offline(self):
        raise httpx.ConnectError("unavailable")

    monkeypatch.setattr("app.engines.llm.ollama.OllamaEngine.models", offline)
    response = client.get("/api/v1/models")
    assert response.status_code == 200
    assert response.json()["ollama_error"] == "Ollama is unreachable."
    assert any(model["name"] == "Qwen3-TTS 0.6B Base" for model in response.json()["assets"])


def test_stream_auto_delivery_strips_tag_from_visible_and_saved_reply(client, monkeypatch):
    import json
    from uuid import uuid4

    profile = client.post("/api/v1/profiles", json={"name": "Synthetic", "consent_voice": True}).json()
    key = profile["id"]
    thread = client.post(f"/api/v1/profiles/{key}/conversations", json={}).json()
    import sqlite3

    with sqlite3.connect(app.state.db_path) as db:
        db.execute("UPDATE profiles SET voice_approved=1 WHERE id=?", (key,))
        db.execute("INSERT INTO voice_styles VALUES (?, 'happy', ?, '', 'now')", (key, str(uuid4())))

    async def chat(self, messages, *args):
        assert "happy" in messages[0]["content"]
        for part in (" [[deli", "very:", "happy]]", " Ciao!", " Come stai?"):
            yield {"message": {"content": part}}

    monkeypatch.setattr("app.engines.llm.ollama.OllamaEngine.chat", chat)
    response = client.post(f"/api/v1/conversations/{thread['id']}/stream", json={
        "prompt": "Ciao!", "auto_delivery": True,
    })
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[0] == {"type": "delivery", "delivery": "happy"}
    text = "".join(event["text"] for event in events if event["type"] == "token")
    assert text.strip() == "Ciao! Come stai?"
    history = client.get(f"/api/v1/conversations/{thread['id']}/messages").json()
    assert history[-1]["content"] == text
