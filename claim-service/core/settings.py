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
    assessment_url: str = "http://localhost:8082"
    assessment_timeout: float = 2.0
    database_url: str = "postgresql+asyncpg://claims:claims@localhost:5432/claims"
    redis_url: str = "redis://localhost:6379/0"
    events_stream: str = "claims.events"
    events_maxlen: int = 10000
    outbox_relay_enabled: bool = True
    outbox_poll_interval_seconds: float = 0.5
    outbox_batch_size: int = 50
    idempotency_ttl_hours: int = 24
    idempotency_purge_interval_seconds: int = 86400
    idempotency_purge_enabled: bool = True
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
