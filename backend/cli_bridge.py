"""
CLI Bridge for invoking YTMusicService directly from Node.js server/index.js
when FastAPI is not running as a separate daemon.
"""

import json
import os
import sys

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from backend.app.services.ytmusic_service import get_ytmusic_service


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "missing_action"}))
        sys.exit(1)

    action = sys.argv[1]
    arg1 = sys.argv[2] if len(sys.argv) > 2 else ""
    arg2 = sys.argv[3] if len(sys.argv) > 3 else ""
    arg3 = sys.argv[4] if len(sys.argv) > 4 else "16"

    svc = get_ytmusic_service()
    try:
        if action == "health":
            print(json.dumps(svc.health_status()))
        elif action == "search":
            res = svc.search(query=arg1, filter_type=arg2 or None, limit=int(arg3 or 16))
            print(res.model_dump_json())
        elif action == "song":
            print(json.dumps(svc.get_song(arg1)))
        elif action == "artist":
            print(svc.get_artist(arg1).model_dump_json())
        elif action == "album":
            print(svc.get_album(arg1).model_dump_json())
        elif action == "playlist":
            print(svc.get_playlist(arg1, limit=int(arg2 or 40)).model_dump_json())
        elif action == "charts":
            print(json.dumps(svc.get_charts(country=arg1 or "ZZ")))
        elif action == "lyrics":
            print(svc.get_lyrics(arg1).model_dump_json())
        else:
            print(json.dumps({"error": f"unknown_action:{action}"}))
            sys.exit(1)
    except Exception as exc:
        print(json.dumps({"error": "ytmusic_bridge_error", "message": str(exc)}))
        sys.exit(2)


if __name__ == "__main__":
    main()
