"""
Centralized application settings for the AarogyaNote FastAPI backend.

Reads configuration exclusively from the backend/.env file.
Service-role credentials (SUPABASE_SERVICE_KEY) are intentionally
backend-only and must never be exposed through API responses or logs.
"""

from __future__ import annotations

import os
from typing import List

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application-wide settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        # Resolve .env relative to this file so the app works regardless of
        # the working directory (repo root *or* backend/).
        env_file=os.path.join(os.path.dirname(__file__), ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Supabase ──────────────────────────────────────────────────────────────
    # Backend-only: service-role key with elevated privileges.
    # NEVER expose this value through API responses, logs, or frontend variables.
    supabase_url: str = ""
    supabase_service_key: str = ""
    supabase_jwt_secret: str = ""

    # ── Gnani AI ──────────────────────────────────────────────────────────────
    gnani_api_key: str = ""
    gnani_stt_url: str = "wss://api.vachana.ai/stt/v3/stream"
    gnani_model: str = "prisma-v3.0"

    # ── Optional Cloud LLMs ───────────────────────────────────────────────────
    gemini_api_key: str = ""
    groq_api_key: str = ""
    openai_api_key: str = ""

    # ── Application ───────────────────────────────────────────────────────────
    # Allowed CORS origins.  Comma-separated string accepted for env-var ease.
    # e.g. CORS_ORIGINS="http://localhost:3000,https://app.example.com"
    cors_origins: str = "http://localhost:3000"

    # Deployment environment: "development", "staging", or "production"
    environment: str = "development"

    # ── Derived helpers ───────────────────────────────────────────────────────
    @field_validator("supabase_url", "supabase_service_key", "supabase_jwt_secret", mode="before")
    @classmethod
    def _strip_string(cls, v: str) -> str:
        return str(v).strip() if v else ""

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _normalise_cors(cls, v: str) -> str:
        return str(v).strip() if v else "http://localhost:3000"

    @property
    def cors_origins_list(self) -> List[str]:
        """Return CORS origins as a Python list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def supabase_jwks_url(self) -> str:
        """Return the Supabase JWKS URL when SUPABASE_URL is configured."""
        if self.supabase_url.startswith("https://"):
            return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
        return ""

    @property
    def supabase_configured(self) -> bool:
        """True only when both URL and service key look like real non-placeholder values."""
        lowered_url = self.supabase_url.lower()
        lowered_key = self.supabase_service_key.lower()
        url_ok = (
            lowered_url.startswith("https://")
            and "supabase.co" in lowered_url
            and "your-project-id" not in lowered_url
        )
        key_ok = (
            len(self.supabase_service_key) > 20
            and not lowered_key.startswith("your_")
            and not lowered_key.startswith("your-")
        )
        return url_ok and key_ok

    @property
    def is_development(self) -> bool:
        return self.environment.lower() == "development"

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"


# Module-level singleton — import and use everywhere:
#   from config import settings
settings = Settings()
