#!/usr/bin/env python3
"""Open the sealed room from the everyday Control UI and read what comes back.

  python3 plugin/tools/room_open_test.py [label]

Starts the everyday chat driver, types "/room open" once, waits, and writes the
answer to the evidence folder. The room's own Control UI is left for the owner.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EVID = os.path.expanduser("~/dev/openclaw-challenge/evidence/tax-room")
DRIVER_PORT = 18895


def post(url, payload):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST")
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.loads(r.read().decode())


def main():
    label = sys.argv[1] if len(sys.argv) > 1 else "room-open"
    os.makedirs(f"{EVID}/shots", exist_ok=True)
    os.makedirs(f"{EVID}/text", exist_ok=True)
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.local/node/bin") + ":" + os.path.expanduser("~/.local/npm-global/bin") + ":" + env.get("PATH", "")
    proc = subprocess.Popen(
        ["bash", "-c", f"cd {HERE}/..; . tools/env.sh; exec node tools/chat.cjs --port {DRIVER_PORT}"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    time.sleep(8)
    try:
        r = post(f"http://127.0.0.1:{DRIVER_PORT}/ask", {
            "prompt": "/room open",
            "out": f"{EVID}/text/{label}.txt",
            "shot": f"{EVID}/shots/{label}.png",
            "quiet": 20, "max": 300})
        print(json.dumps(r))
    finally:
        try:
            post(f"http://127.0.0.1:{DRIVER_PORT}/quit", {})
        except Exception:
            pass
        time.sleep(2)
        proc.terminate()


if __name__ == "__main__":
    main()
