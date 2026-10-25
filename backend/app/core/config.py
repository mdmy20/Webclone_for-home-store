"""
mdymusic — Backend Configuration & Environment Settings
All sensitive credentials (if any optional ytmusicapi auth is configured) live outside the repo.
"""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    app_name: str = "mdymusic-ytmusicapi-service"
    version: str = "2.1.0"
    ytmusic_enabled: bool = os.getenv("MDYMUSIC_YTMUSIC_ENABLED", "true").lower() in ("1", "true", "yes")
    ytmusic_auth_file: str = os.getenv("MDYMUSIC_YTMUSIC_AUTH_FILE", "").strip()
    ytmusic_language: str = os.getenv("MDYMUSIC_YTMUSIC_LANGUAGE", "en").strip()
    ytmusic_location: str = os.getenv("MDYMUSIC_YTMUSIC_LOCATION", "US").strip()
    request_timeout_seconds: float = float(os.getenv("MDYMUSIC_YTMUSIC_TIMEOUT", "8.0"))
    cache_ttl_seconds: int = int(os.getenv("MDYMUSIC_YTMUSIC_CACHE_TTL", "300"))
    max_retries: int = int(os.getenv("MDYMUSIC_YTMUSIC_MAX_RETRIES", "2"))
    rate_limit_per_minute: int = int(os.getenv("MDYMUSIC_RATE_LIMIT_PER_MIN", "90"))


def get_settings() -> Settings:
    return Settings()
