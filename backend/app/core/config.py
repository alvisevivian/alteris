from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_name: str = "Alteris"
    host: str = "127.0.0.1"
    port: int = 8000
    data_dir: Path = Path("../data")
    database_url: str = "sqlite+aiosqlite:///../data/alteris.db"
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen3.5:9b"
    allowed_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    animation_bridge_url: str = "http://127.0.0.1:8088"

    @property
    def origins(self) -> list[str]:
        return [value.strip() for value in self.allowed_origins.split(",") if value.strip()]


settings = Settings()
