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
    policy_grpc_target: str = "localhost:50051"
    policy_grpc_timeout: float = 2.0
    database_url: str = "postgresql+asyncpg://claims:claims@localhost:5432/claims"
    idempotency_ttl_hours: int = 24
    idempotency_purge_interval_seconds: int = 86400
    idempotency_purge_enabled: bool = True
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
