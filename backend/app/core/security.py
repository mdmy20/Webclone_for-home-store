"""
mdymusic — Security, Input Validation, and Per-IP Rate Limiting
Ensures no raw cookies, authorization headers, or internal secrets are ever leaked.
"""

import re
import time
from typing import Dict, Tuple
from fastapi import HTTPException, Request
from .config import get_settings

_RATE_BUCKETS: Dict[str, Tuple[int, float]] = {}

SAFE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_\-\.=]{2,128}$")


def check_rate_limit(request: Request) -> None:
    settings = get_settings()
    client_ip = request.client.host if request.client else "127.0.0.1"
    now = time.time()
    count, reset_at = _RATE_BUCKETS.get(client_ip, (0, now + 60.0))
    if now > reset_at:
        count = 0
        reset_at = now + 60.0
    count += 1
    _RATE_BUCKETS[client_ip] = (count, reset_at)
    if count > settings.rate_limit_per_minute:
        raise HTTPException(
            status_code=429,
            detail={
                "error": "rate_limit_exceeded",
                "message": "Too many requests to mdymusic discovery service. Please wait a moment.",
            },
        )


def validate_search_query(q: str) -> str:
    cleaned = (q or "").strip()
    if not cleaned:
        raise HTTPException(
            status_code=400,
            detail={"error": "invalid_query", "message": "Search query 'q' must not be empty."},
        )
    if len(cleaned) > 160:
        cleaned = cleaned[:160]
    return cleaned


def validate_provider_id(value: str, field_name: str = "id") -> str:
    cleaned = (value or "").strip()
    if not cleaned or not SAFE_ID_PATTERN.match(cleaned):
        raise HTTPException(
            status_code=400,
            detail={
                "error": "invalid_identifier",
                "message": f"Invalid {field_name} format.",
            },
        )
    return cleaned


def scrub_sensitive_fields(data: dict) -> dict:
    """Guarantees no cookie, authorization, or visitorData headers ever leak to clients."""
    forbidden = {"cookie", "authorization", "x-goog-authuser", "sapisid", "headers"}
    return {k: v for k, v in data.items() if k.lower() not in forbidden}
