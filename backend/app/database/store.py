from pathlib import Path

import aiosqlite


class Store:
    def __init__(self, db_path: Path):
        self.db_path = db_path

    async def initialize(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        async with aiosqlite.connect(self.db_path) as db:
            await db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS profiles (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL,
                    consent_voice INTEGER NOT NULL DEFAULT 0, consent_likeness INTEGER NOT NULL DEFAULT 0,
                    voice_reference_path TEXT, voice_transcript TEXT, voice_approved INTEGER NOT NULL DEFAULT 0,
                    metahuman_path TEXT, face_approved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY, profile_id TEXT, title TEXT NOT NULL, created_at TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS conversations_profile ON conversations(profile_id, created_at);
                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL,
                    content TEXT NOT NULL, created_at TEXT NOT NULL);
                CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_id, created_at);
                CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS voice_styles (
                    profile_id TEXT NOT NULL, delivery TEXT NOT NULL, media_id TEXT NOT NULL,
                    transcript TEXT NOT NULL, approved_at TEXT NOT NULL, PRIMARY KEY(profile_id, delivery));
                CREATE TABLE IF NOT EXISTS media (
                    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, kind TEXT NOT NULL, filename TEXT NOT NULL,
                    stage TEXT NOT NULL, bytes INTEGER NOT NULL, submitted TEXT NOT NULL,
                    started TEXT, ended TEXT, details TEXT NOT NULL DEFAULT '{}', error TEXT);
                CREATE INDEX IF NOT EXISTS media_profile ON media(profile_id, submitted);
                CREATE TABLE IF NOT EXISTS model_jobs (
                    id TEXT PRIMARY KEY, model TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL,
                    submitted TEXT NOT NULL, ended TEXT, downloaded INTEGER NOT NULL DEFAULT 0,
                    layer_done INTEGER NOT NULL DEFAULT 0, layer_total INTEGER NOT NULL DEFAULT 0,
                    bytes_per_second INTEGER NOT NULL DEFAULT 0);
                UPDATE model_jobs SET stage='failed',status='Server stopped during this download.',
                    ended=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE stage IN ('queued','downloading');
            """)
            columns = {row[1] for row in await (await db.execute("PRAGMA table_info(profiles)")).fetchall()}
            for name in ("description", "personality", "instructions"):
                if name not in columns:
                    await db.execute(f"ALTER TABLE profiles ADD COLUMN {name} TEXT NOT NULL DEFAULT ''")
            for name in ("avatar_media_id", "voice_media_id", "face_media_id", "voice_consent_at", "face_consent_at", "voice_approved_at", "voice_preview_at", "avatar_mesh_id", "face_approved_at"):
                if name not in columns:
                    await db.execute(f"ALTER TABLE profiles ADD COLUMN {name} TEXT")
            await db.execute("""
                UPDATE media SET stage='failed', error='The server restarted while processing.',
                    ended=strftime('%Y-%m-%dT%H:%M:%fZ','now')
                WHERE stage IN ('queued','probing','extracting','transcribing','screening')
            """)
            await db.commit()
