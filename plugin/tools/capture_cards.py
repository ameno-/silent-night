#!/usr/bin/env python3
"""Capture the two approval cards in the everyday chat, with the room open.

  python3 plugin/tools/capture_cards.py

Opens the room with the plugin, asks the room's agent for a short note, opens the door
(card + screenshot), lets the room send the note, releases it (card + screenshot) and
closes the room. Screenshots land in evidence/tax-room/shots.
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EVID = os.path.expanduser("~/dev/openclaw-challenge/evidence/tax-room")
TOKEN = "/dev/shm/silent-night-room-tax-room/token"
DAY, ROOM = 18897, 18898


def post(port, path, payload, timeout=900):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(payload).encode(), method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read().decode()
    try:
        return json.loads(body)
    except Exception:
        return {"raw": body[:200]}


def start(port, extra):
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.local/node/bin") + ":" + os.path.expanduser("~/.local/npm-global/bin") + ":" + env.get("PATH", "")
    p = subprocess.Popen(["bash", "-c", f"cd {HERE}/..; . tools/env.sh; exec node tools/chat.cjs --port {port} {extra}"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    time.sleep(20)
    return p


def ask(port, prompt, label, quiet=25, max=600):
    print(f"-> {label}", flush=True)
    for attempt in range(3):
        try:
            r = post(port, "/ask", {"prompt": prompt, "out": f"{EVID}/text/{label}.txt", "shot": f"{EVID}/shots/{label}.png", "quiet": quiet, "max": max})
            print(f"   {label}: {json.dumps(r)}", flush=True)
            return r
        except Exception as e:
            print(f"   retry {attempt}: {e}", flush=True)
            time.sleep(20)
    return {}


def card(port, shot, timeout=300):
    box = {}
    t = threading.Thread(target=lambda: box.update(post(port, "/autoclick", {"text": "Allow once", "timeout": timeout, "shot": shot})), daemon=True)
    t.start()
    return box, t


def main():
    os.makedirs(f"{EVID}/shots", exist_ok=True)
    os.makedirs(f"{EVID}/text", exist_ok=True)
    day = start(DAY, f"--record {EVID}/video/cards-day")
    room = None
    try:
        ask(DAY, "/room open", "capture-open")
        for _ in range(60):
            try:
                with urllib.request.urlopen("http://127.0.0.1:18790/", timeout=3) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(3)
        # the room's driver can only start once the room's token file exists
        room = start(ROOM, f"--url http://127.0.0.1:18790/ --token-file {TOKEN} --record {EVID}/video/cards-room")
        ask(ROOM, "Write a short note (ten lines or fewer) to /sandbox/outbox/note.txt: the top three findings for the CPA and for estate counsel. Show me the text. Do not send it yet.", "capture-note-write", quiet=20, max=600)
        box, t = card(DAY, f"{EVID}/shots/card-door.png")
        ask(DAY, "Open the room's door for one note.", "capture-door", quiet=20, max=300)
        t.join(timeout=60)
        print("   door card:", json.dumps(box), flush=True)
        ask(ROOM, "The door is open. Send the note now with python3 /sandbox/door/send_note.py /sandbox/outbox/note.txt and show me what it printed.", "capture-send", quiet=20, max=300)
        box2, t2 = card(DAY, f"{EVID}/shots/card-note.png")
        ask(DAY, "Release the waiting note.", "capture-release", quiet=20, max=300)
        t2.join(timeout=60)
        print("   note card:", json.dumps(box2), flush=True)
        time.sleep(5)
        post(DAY, "/shot", {"shot": f"{EVID}/shots/capture-after-release.png"})
        ask(DAY, "/room close", "capture-close", quiet=25, max=300)
        time.sleep(10)
        post(DAY, "/shot", {"shot": f"{EVID}/shots/capture-receipt.png"})
    finally:
        for port in (DAY, ROOM):
            try:
                post(port, "/quit", {})
            except Exception:
                pass
        time.sleep(4)
        for p in (day, room):
            p.terminate()


if __name__ == "__main__":
    main()
