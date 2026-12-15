import socket
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

VERSION_FILE = Path(__file__).resolve().parent.parent / "VERSION"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "policy-service"
    version: str = Field(default_factory=lambda: VERSION_FILE.read_text().strip())
    http_port: int = 8080
    grpc_port: int = 50051
    grpc_enabled: bool = True
    redis_url: str = "redis://localhost:6379/0"
    events_enabled: bool = True
    events_stream: str = "claims.events"
    events_group: str = "policy-service"
    events_consumer: str = Field(default_factory=socket.gethostname, validation_alias="HOSTNAME")
    events_claim_idle_ms: int = 60000
    log_level: str = "INFO"
    database_url: str = "postgresql+asyncpg://policy:policy@localhost:5432/policies"


@lru_cache
def get_settings() -> Settings:
    return Settings()
