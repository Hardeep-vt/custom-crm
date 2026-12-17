from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or local env files."""

    model_config = SettingsConfigDict(
        # Keep local secrets in .env and let Neon-provided values override them.
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+psycopg://crm:%40crm123@localhost:5433/custom_crm"
    database_url_unpooled: str | None = None
    secret_key: str = "development-only-change-me-please-rotate"
    cors_origins: list[str] = ["http://localhost:5173"]
    storage_bucket: str = "uploads"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_endpoint_url_s3: str | None = None
    aws_region: str | None = None

    @field_validator("database_url", "database_url_unpooled", mode="before")
    @classmethod
    def use_psycopg_driver(cls, value: str | None) -> str | None:
        """Use psycopg 3 for provider PostgreSQL URLs without an explicit driver."""
        if isinstance(value, str) and value.startswith(("postgres://", "postgresql://")):
            return "postgresql+psycopg://" + value.split("://", maxsplit=1)[1]
        return value


@lru_cache
def get_settings() -> Settings:
    """Return the cached application settings."""
    return Settings()
