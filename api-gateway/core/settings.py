from functools import lru_cache
from pathlib import Path
from typing import Optional

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

VERSION_FILE = Path(__file__).resolve().parent.parent / "VERSION"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "api-gateway"
    version: str = Field(default_factory=lambda: VERSION_FILE.read_text().strip())
    http_port: int = 8000
    log_level: str = "INFO"

    policy_url: str = Field(
        default="http://localhost:8080",
        validation_alias=AliasChoices("POLICY_URL", "POLICY_SERVICE_URL"),
    )
    claim_url: str = Field(
        default="http://localhost:8081",
        validation_alias=AliasChoices("CLAIM_URL", "CLAIM_SERVICE_URL"),
    )
    assessment_url: str = Field(
        default="http://localhost:8082",
        validation_alias=AliasChoices("ASSESSMENT_URL", "ASSESSMENT_SERVICE_URL"),
    )
    redis_url: str = "redis://localhost:6379/0"
    redis_enabled: bool = True
    events_stream: str = "claims.events"
    sse_ping_interval_ms: int = 15000

    jwt_secret: str = "autoinsure-dev-jwt-secret-change-in-prod-32bytes"
    jwt_ttl_min: int = 60
    cookie_secure: bool = True

    login_rate_limit: int = 5
    login_rate_window_sec: int = 60
    users_json: Optional[str] = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
