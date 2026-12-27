#!/usr/bin/env python3
"""Send one file through the door: POST it and print its SHA-256 and size.

Python 3.12, standard library only. The address comes from $SILENT_NIGHT_OUTBOX
(default http://host.openshell.internal:19002/note). urllib honours the sandbox proxy settings.
"""
import os
import sys
import urllib.error
import urllib.request

URL = os.environ.get("SILENT_NIGHT_OUTBOX", "http://host.openshell.internal:19002/note")


def main(argv):
    if len(argv) != 2:
        print("usage: send_note.py FILE", file=sys.stderr)
        return 2
    with open(argv[1], "rb") as f:
        data = f.read()
    req = urllib.request.Request(URL, data=data, method="POST",
                                 headers={"content-type": "application/octet-stream"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode("utf-8", errors="replace").strip()
            print(body)
            return 0 if r.status == 200 else 1
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace").strip()
        print(body or f"refused: HTTP {e.code}", file=sys.stderr)
    except OSError:
        print("could not reach the door", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
