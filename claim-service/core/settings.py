from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

VERSION_FILE = Path(__file__).resolve().parent.parent / "VERSION"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "claim-service"
    version: str = Field(default_factory=lambda: VERSION_FILE.read_text().strip())
    http_port: int = 8081
    policy_service_url: str = "http://localhost:8080"
    database_url: str = "postgresql+asyncpg://claims:claims@localhost:5432/claims"
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
