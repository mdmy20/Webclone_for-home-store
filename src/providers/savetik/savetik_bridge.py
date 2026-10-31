#!/usr/bin/env python3
"""
SaveTik Backend HTTP Bridge
Performs server-side requests to https://savetik.co/api/ajaxSearch using curl_cffi
Chrome TLS impersonation so Cloudflare does not block the backend request.
Never invoked with shell interpolation; arguments are passed strictly as argv.
"""

import json
import os
import sys
from curl_cffi import requests as creq

DEFAULT_SAVETIK_ENDPOINT = os.environ.get(
    "SAVETIK_BASE_URL", "https://savetik.co/api/ajaxSearch"
)

SAVETIK_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36",
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "X-Requested-With": "XMLHttpRequest",
    "Origin": "https://savetik.co",
    "Referer": "https://savetik.co/en2",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
}


def fetch_savetik(
    tiktok_url: str,
    timeout_sec: float = 30.0,
    endpoint: str = DEFAULT_SAVETIK_ENDPOINT,
) -> dict:
    payload = {
        "q": tiktok_url,
        "lang": "en",
        "cftoken": "",
    }
    resp = creq.post(
        endpoint,
        headers=SAVETIK_HEADERS,
        data=payload,
        impersonate="chrome",
        timeout=max(30.0, float(timeout_sec)),
    )
    content_type = resp.headers.get("content-type", "") or ""
    raw_bytes = resp.content or b""
    response_size = len(raw_bytes)
    raw_text = resp.text or ""

    if resp.status_code != 200:
        return {
            "ok": False,
            "httpStatus": resp.status_code,
            "contentType": content_type,
            "responseSize": response_size,
            "error": f"HTTP_{resp.status_code}",
        }

    try:
        data = resp.json()
        return {
            "ok": True,
            "httpStatus": resp.status_code,
            "contentType": content_type,
            "responseSize": response_size,
            "isJson": True,
            "response": data,
        }
    except Exception:
        return {
            "ok": True,
            "httpStatus": resp.status_code,
            "contentType": content_type,
            "responseSize": response_size,
            "isJson": False,
            "rawText": raw_text,
        }


def resolve_redirect(short_url: str, timeout_sec: float = 15.0) -> dict:
    resp = creq.get(
        short_url,
        impersonate="chrome",
        allow_redirects=True,
        timeout=timeout_sec,
    )
    return {
        "ok": True,
        "finalUrl": str(resp.url),
    }


def ping_savetik(timeout_sec: float = 10.0, endpoint: str = "https://savetik.co/en2") -> dict:
    resp = creq.get(
        endpoint,
        impersonate="chrome",
        timeout=timeout_sec,
    )
    return {
        "ok": 200 <= resp.status_code < 400,
        "httpStatus": resp.status_code,
    }


def main():
    if len(sys.argv) < 2:
        sys.stdout.write(json.dumps({"ok": False, "error": "MISSING_ARGS"}))
        sys.exit(1)

    mode = sys.argv[1]
    target_url = sys.argv[2] if len(sys.argv) > 2 else ""
    timeout_sec = float(sys.argv[3]) if len(sys.argv) > 3 else 30.0
    endpoint = sys.argv[4] if len(sys.argv) > 4 else DEFAULT_SAVETIK_ENDPOINT

    try:
        if mode == "extract":
            result = fetch_savetik(target_url, timeout_sec, endpoint)
        elif mode == "resolve":
            result = resolve_redirect(target_url, timeout_sec)
        elif mode == "ping":
            result = ping_savetik(timeout_sec)
        else:
            result = {"ok": False, "error": "UNKNOWN_MODE"}
        sys.stdout.write(json.dumps(result))
    except Exception as exc:
        err_name = type(exc).__name__
        is_timeout = "Timeout" in err_name or "timeout" in str(exc).lower()
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "isTimeout": is_timeout,
                    "error": "TIMEOUT" if is_timeout else err_name,
                }
            )
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
