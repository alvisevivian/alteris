import aiosqlite
from pathlib import Path


class Store:
    def __init__(self, db_path: Path): self.db_path = db_path

    async def initialize(self) -> None:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        async with aiosqlite.connect(self.db_path) as db:
            await db.executescript('''
              PRAGMA journal_mode=WAL;
              CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL,
                consent_voice INTEGER NOT NULL DEFAULT 0, consent_likeness INTEGER NOT NULL DEFAULT 0,
                voice_reference_path TEXT, voice_transcript TEXT, voice_approved INTEGER NOT NULL DEFAULT 0,
                metahuman_path TEXT, face_approved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, profile_id TEXT, title TEXT NOT NULL, created_at TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);
            ''')
            await db.commit()
