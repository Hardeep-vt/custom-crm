from functools import lru_cache

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or local env files."""

    model_config = SettingsConfigDict(
        # Keep Neon credentials in ignored local files, never in source control.
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str
    database_url_unpooled: str | None = None
    secret_key: str = "development-only-change-me-please-rotate"
    cron_secret: str | None = None
    cors_origins: list[str] = ["http://localhost:5173"]
    storage_bucket: str = "uploads"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_endpoint_url_s3: str | None = None
    aws_region: str | None = None
    quote_reminder_smtp_host: str | None = None
    quote_reminder_smtp_port: int = 465
    quote_reminder_smtp_from: str | None = None
    quote_reminder_smtp_username: str | None = None
    quote_reminder_smtp_password: SecretStr | None = None
    quote_bank_account_key: SecretStr | None = None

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
