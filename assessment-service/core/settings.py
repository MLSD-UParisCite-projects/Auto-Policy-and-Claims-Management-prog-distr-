from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

VERSION_FILE = Path(__file__).resolve().parent.parent / "VERSION"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "assessment-service"
    version: str = Field(default_factory=lambda: VERSION_FILE.read_text().strip())
    http_port: int = 8082
    log_level: str = "INFO"
    database_url: str = "postgresql+asyncpg://assessment:assessment@localhost:5432/assessments"
    ai_mode: Literal["mock", "claude", "gemini"] = "mock"
    claude_model: str = "claude-opus-5-5"
    claude_effort: Literal["low", "medium", "high", "xhigh", "max"] = "high"
    gemini_model: str = "gemini-3.8-flash"
    ai_timeout_seconds: float = 90
    max_photos: int = 6
    max_photo_bytes: int = 5 * 1024 * 1024
    max_image_side: int = 1568
    image_workers: int = 1
    policy_grpc_target: str = "localhost:50051"
    policy_timeout_seconds: float = 2.0
    timezone: str = "Europe/Paris"
    photos_dir: Path = Path("data/photos")


@lru_cache
def get_settings() -> Settings:
    return Settings()
