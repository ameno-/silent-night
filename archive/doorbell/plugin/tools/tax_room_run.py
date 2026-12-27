#!/usr/bin/env python3
"""Run the sealed tax room end to end with the clean-room skills.

  python3 plugin/tools/tax_room_run.py [--skip-questions]

Everyday chat (127.0.0.1:18789): /room open, the two approval cards, /room close.
Room chat (127.0.0.1:18790): the four questions, then the note for the CPA and the estate
attorney, written first and sent through the door afterwards.

Evidence lands in evidence/tax-room-2/.
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
EVID = os.path.expanduser(os.environ.get("TAX_ROOM_EVID", "~/dev/openclaw-challenge/evidence/tax-room-2"))
TOKEN = "/dev/shm/silent-night-room-tax-room/token"
DAY, ROOM = 18897, 18898
QUESTIONS = os.path.expanduser("~/dev/openclaw-challenge/tax-estate-room/household/questions.md")
DAY_URL = os.environ.get("TAX_ROOM_DAY_URL", "")
DAY_TOKEN_FILE = os.environ.get("TAX_ROOM_DAY_TOKEN_FILE", "")
DAY_NO_TOKEN = os.environ.get("TAX_ROOM_DAY_NO_TOKEN") == "1"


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


def ask(port, prompt, label, quiet=25, max=900):
    print(f"-> {label}", flush=True)
    for attempt in range(3):
        try:
            r = post(port, "/ask", {"prompt": prompt, "out": f"{EVID}/text/{label}.txt", "shot": f"{EVID}/shots/{label}.png", "quiet": quiet, "max": max})
            print(f"   {label}: {json.dumps(r)}", flush=True)
            return r
        except Exception as e:
            print(f"   retry {attempt}: {e}", flush=True)
            try:
                post(port, "/reload")   # the page may have loaded before the room's Gateway was ready
            except Exception:
                pass
            time.sleep(20)
    return {}


def questions():
    text = open(QUESTIONS).read()
    body = text.split("---", 1)[1] if "---" in text else text
    import re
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


def card(port, shot, timeout=300):
    box = {}
    t = threading.Thread(target=lambda: box.update(post(port, "/autoclick", {"text": "Allow once", "timeout": timeout, "shot": shot})), daemon=True)
    t.start()
    return box, t


def main():
    skip_q = "--skip-questions" in sys.argv
    for d in ("shots", "text", "video", "outbox"):
        os.makedirs(f"{EVID}/{d}", exist_ok=True)
    day_args = f"--record {EVID}/video/day --meta {EVID}/meta-day.json"
    if DAY_URL: day_args += f" --url {DAY_URL}"
    if DAY_TOKEN_FILE: day_args += f" --token-file {DAY_TOKEN_FILE}"
    if DAY_NO_TOKEN: day_args += " --no-token"
    day = start(DAY, day_args)
    room = None
    try:
        ask(DAY, "/room open", "day-open")
        for _ in range(80):
            try:
                with urllib.request.urlopen("http://127.0.0.1:18790/", timeout=3) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(3)
        time.sleep(60)   # the room's own Gateway serves the page a little after the sandbox answers
        ask(DAY, "/room check", "day-check", quiet=12, max=120)
        room = start(ROOM, f"--url http://127.0.0.1:18790/ --token-file {TOKEN} --record {EVID}/video/room --meta {EVID}/meta-room.json")
        if not skip_q:
            for i, q in enumerate(questions(), start=1):
                ask(ROOM, q, f"room-q{i}", quiet=25, max=900)
        # the note first, then the door
        ask(ROOM, "Write the shared note for the CPA and estate attorney the way the skills say, and show me the full text. Do not send it yet.", "room-note-write", quiet=25, max=900)
        box, t = card(DAY, f"{EVID}/shots/card-door.png")
        ask(DAY, "Open the room's door for one note.", "day-door", quiet=20, max=300)
        t.join(timeout=90)
        print("   door card:", json.dumps(box), flush=True)
        ask(ROOM, "The door is open. Send the note now, following the door skill, and show me exactly what it printed.", "room-send", quiet=20, max=600)
        box2, t2 = card(DAY, f"{EVID}/shots/card-note.png")
        ask(DAY, "Release the waiting note.", "day-release", quiet=20, max=300)
        t2.join(timeout=90)
        print("   note card:", json.dumps(box2), flush=True)
        time.sleep(5)
        post(DAY, "/shot", {"shot": f"{EVID}/shots/day-after-release.png"})
        ask(DAY, "/room close", "day-close", quiet=25, max=300)
        time.sleep(12)
        post(DAY, "/shot", {"shot": f"{EVID}/shots/day-receipt.png"})
        outbox = os.path.expanduser("~/SilentNight/outbox")
        for f in os.listdir(outbox) if os.path.isdir(outbox) else []:
            if f.endswith(".bin"):
                open(f"{EVID}/outbox/{f}", "wb").write(open(os.path.join(outbox, f), "rb").read())
    finally:
        for port in (DAY, ROOM):
            if port:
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
