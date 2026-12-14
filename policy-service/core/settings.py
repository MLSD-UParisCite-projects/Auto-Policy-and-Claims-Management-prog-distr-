from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "policy-service"
    version: str = "1.1.0"
    http_port: int = 8080
    grpc_port: int = 50051
    grpc_enabled: bool = True
    log_level: str = "INFO"
    database_url: str = "postgresql+asyncpg://policy:policy@localhost:5432/policies"


@lru_cache
def get_settings() -> Settings:
    return Settings()
