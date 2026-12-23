#!/usr/bin/env python3
"""Run the sealed tax room end to end, through the real Control UIs.

Everyday chat (127.0.0.1:18789): /room open, /room door, the two approval cards, /room close.
Room chat (127.0.0.1:18790): the four questions, then the note for the CPA and the estate attorney.

  python3 plugin/tools/room_trial.py [--skip-open] [--skip-questions]

Screenshots land in evidence/tax-room/shots, page text in evidence/tax-room/text, videos in
evidence/tax-room/video/. Nothing here prints a token.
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
ROOM_TOKEN = "/dev/shm/silent-night-room-tax-room/token"
DAY_PORT = 18895
ROOM_PORT = 18896


def post(port, path, payload, timeout=900):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(payload).encode(), method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = r.read().decode()
    try:
        return json.loads(body)
    except Exception:
        return {"raw": body[:400]}


def start(port, extra):
    env = dict(os.environ)
    env["PATH"] = os.path.expanduser("~/.local/node/bin") + ":" + os.path.expanduser("~/.local/npm-global/bin") + ":" + env.get("PATH", "")
    cmd = f"cd {HERE}/..; . tools/env.sh; exec node tools/chat.cjs --port {port} {extra}"
    p = subprocess.Popen(["bash", "-c", cmd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
    time.sleep(9)
    return p


def ask(port, prompt, label, quiet=25, max=900):
    print(f"-> {label}", flush=True)
    r = post(port, "/ask", {"prompt": prompt, "out": f"{EVID}/text/{label}.txt", "shot": f"{EVID}/shots/{label}.png", "quiet": quiet, "max": max})
    print(f"   {label}: {json.dumps(r)}", flush=True)
    return r


def click(port, text):
    print(f"-> click {text!r}", flush=True)
    r = post(port, "/click", {"text": text})
    print(f"   clicked: {json.dumps(r)}", flush=True)
    return r


def shot(port, name):
    post(port, "/shot", {"shot": f"{EVID}/shots/{name}.png"})


def questions():
    """The four questions, in the order the household typed them."""
    path = os.path.expanduser("~/dev/openclaw-challenge/tax-estate-room/household/questions.md")
    text = open(path).read()
    body = text.split("---", 1)[1] if "---" in text else text
    parts, current, buf = [], None, []
    for line in body.splitlines():
        m = re.match(r"^\*\*(\d+)\.\*\*\s*(.*)$", line)
        if m:
            if current is not None:
                parts.append((current, "\n".join(buf).strip()))
            current, buf = int(m.group(1)), [m.group(2)]
        elif current is not None:
            buf.append(line)
    if current is not None:
        parts.append((current, "\n".join(buf).strip()))
    return [t for _, t in sorted(parts)]


import re  # noqa: E402  (used by questions())


def main():
    skip_open = "--skip-open" in sys.argv
    skip_q = "--skip-questions" in sys.argv
    os.makedirs(f"{EVID}/shots", exist_ok=True)
    os.makedirs(f"{EVID}/text", exist_ok=True)
    os.makedirs(f"{EVID}/video", exist_ok=True)
    day = start(DAY_PORT, f"--record {EVID}/video/day")
    room = None
    try:
        if os.environ.get("TRIAL_NEW_SESSION") == "1":
            post(DAY_PORT, "/new", {})  # a fresh session: note that a new session has no approval route
            time.sleep(3)
        if not skip_open:
            ask(DAY_PORT, "/room open", "day-open")
            # the room's own Control UI has to answer before the room driver can load it
            for _ in range(60):
                try:
                    with urllib.request.urlopen("http://127.0.0.1:18790/", timeout=3) as r:
                        if r.status == 200:
                            break
                except Exception:
                    time.sleep(3)
            print("room is up", flush=True)
        if room is None:
            room = start(ROOM_PORT, f"--url http://127.0.0.1:18790/ --token-file {ROOM_TOKEN} --record {EVID}/video/room")
        if not skip_q:
            for i, q in enumerate(questions(), start=1):
                ask(ROOM_PORT, q, f"room-q{i}", quiet=45, max=900)
        ask(ROOM_PORT, "Write a short note for our CPA and for our estate attorney, with the findings of this review and the questions only they can answer. Show me the full text before you send anything.", "room-note-request", quiet=45, max=900)
        # the card is clicked the moment it appears: it expires three minutes after the request
        box = {}
        LABEL = "door"
        t = threading.Thread(target=lambda: box.update(post(DAY_PORT, "/autoclick", {"text": "Allow once", "timeout": 300, "shot": f"{EVID}/shots/card-{LABEL}.png"})), daemon=True)
        t.start()
        ask(DAY_PORT, "Open the room's door for one note.", "day-door", quiet=20, max=300)
        shot(DAY_PORT, "day-door-card")
        t.join(timeout=90)
        print("   door card clicked:", json.dumps(box), flush=True)
        time.sleep(8)
        shot(DAY_PORT, "day-door-open")
        ask(ROOM_PORT, "The door is open. Send the note now, with the sender, and show me what it printed.", "room-send-note", quiet=45, max=900)
        box2 = {}
        LABEL = "note"
        t2 = threading.Thread(target=lambda: box2.update(post(DAY_PORT, "/autoclick", {"text": "Allow once", "timeout": 300, "shot": f"{EVID}/shots/card-{LABEL}.png"})), daemon=True)
        t2.start()
        ask(DAY_PORT, "Release the waiting note.", "day-release", quiet=20, max=300)
        shot(DAY_PORT, "day-note-card")
        t2.join(timeout=60)
        print("   note card clicked:", json.dumps(box2), flush=True)
        time.sleep(8)
        shot(DAY_PORT, "day-note-released")
        ask(DAY_PORT, "/room close", "day-close", quiet=25, max=300)
        time.sleep(10)
        shot(DAY_PORT, "day-receipt")
    finally:
        for port in (DAY_PORT, ROOM_PORT):
            try:
                post(port, "/quit", {})
            except Exception:
                pass
        time.sleep(4)
        for p in (day, room):
            if p:
                p.terminate()


if __name__ == "__main__":
    main()
