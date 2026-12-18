"""Typed application settings loaded from environment variables."""

from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized configuration for ESSIVIVI Backend."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_env: str = "development"
    app_name: str = "ESSIVIVI – La livraison de boissons à Lomé"
    api_v1_prefix: str = "/api/v1"

    # PostgreSQL + PostGIS
    database_url: str = Field(
        default="postgresql+psycopg://essivivi:change_me_local_dev_password@localhost:5432/essivivi_db"
    )

    # Redis
    redis_url: str = Field(default="redis://localhost:6379/0")

    # JWT & Security
    jwt_secret_key: str = Field(
        default="essivivi-dev-only-secret-key-change-in-production-32chars"
    )
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 60
    jwt_refresh_token_expire_days: int = 7

    # Default Assignment Algorithm Weights
    assignment_weight_distance: float = 0.35
    assignment_weight_stock: float = 0.30
    assignment_weight_load: float = 0.20
    assignment_weight_rating: float = 0.15
    assignment_max_detour_km: float = 6.0
    assignment_offer_timeout_seconds: int = 45
    assignment_max_active_orders: int = 3

    # Mobile Money / DrimPay Optional Adapter
    drimpay_enabled: bool = False
    drimpay_base_url: str = "https://drimpay.com/sandbox-api/v2"
    drimpay_api_key: str = ""
    drimpay_webhook_secret: str = ""

    # CORS
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def normalized_database_url(self) -> str:
        """Ensure SQLAlchemy uses psycopg v3 dialect for both sync and async."""
        url = self.database_url
        if url.startswith("postgres://"):
            return url.replace("postgres://", "postgresql+psycopg://", 1)
        if url.startswith("postgresql://"):
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        if url.startswith("postgresql+asyncpg://"):
            return url.replace("postgresql+asyncpg://", "postgresql+psycopg://", 1)
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()


settings = get_settings()
