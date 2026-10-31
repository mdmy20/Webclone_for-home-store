#!/usr/bin/env python3
"""
SaveTik Backend HTTP Bridge
Performs server-side requests to https://savetik.co/api/ajaxSearch using curl_cffi
Chrome TLS impersonation so Cloudflare does not block the backend request.
Never invoked with shell interpolation; arguments are passed strictly as argv.
"""

import json
import sys
from curl_cffi import requests as creq

SAVETIK_ENDPOINT = "https://savetik.co/api/ajaxSearch"


def fetch_savetik(tiktok_url: str, timeout_sec: float = 20.0) -> dict:
    headers = {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        "Origin": "https://savetik.co",
        "Referer": "https://savetik.co/en2",
        "Accept": "application/json, text/javascript, */*; q=0.01",
    }
    payload = {
        "q": tiktok_url,
        "lang": "en",
        "cftoken": "",
    }
    resp = creq.post(
        SAVETIK_ENDPOINT,
        headers=headers,
        data=payload,
        impersonate="chrome",
        timeout=timeout_sec,
    )
    if resp.status_code != 200:
        return {
            "ok": False,
            "httpStatus": resp.status_code,
            "error": f"HTTP {resp.status_code}",
        }
    try:
        data = resp.json()
    except Exception:
        return {
            "ok": False,
            "httpStatus": resp.status_code,
            "error": "NON_JSON_RESPONSE",
        }
    return {
        "ok": True,
        "httpStatus": 200,
        "response": data,
    }


def resolve_redirect(short_url: str, timeout_sec: float = 10.0) -> dict:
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


def main():
    if len(sys.argv) < 3:
        sys.stdout.write(json.dumps({"ok": False, "error": "MISSING_ARGS"}))
        sys.exit(1)

    mode = sys.argv[1]
    target_url = sys.argv[2]
    timeout_sec = float(sys.argv[3]) if len(sys.argv) > 3 else 20.0

    try:
        if mode == "extract":
            result = fetch_savetik(target_url, timeout_sec)
        elif mode == "resolve":
            result = resolve_redirect(target_url, timeout_sec)
        else:
            result = {"ok": False, "error": "UNKNOWN_MODE"}
        sys.stdout.write(json.dumps(result))
    except Exception as exc:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "error": type(exc).__name__,
                }
            )
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
