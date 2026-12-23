#!/usr/bin/env python3
"""Drive one recorded Control UI run: type the prompt once, answer approval cards (allow|deny) as a user would,
count cards and time, save screenshot, transcript text and video. usage: on_run.py LABEL PROMPT allow|deny [max_seconds]"""
import json, os, subprocess, sys, time, urllib.request
label, prompt, decision = sys.argv[1:4]; maxs = int(sys.argv[4]) if len(sys.argv) > 4 else 420
E = os.path.expanduser("~/dev/openclaw-challenge/evidence/plugin-trial"); P = 18897
for d in ("shots", "text", "video"): os.makedirs(f"{E}/{d}", exist_ok=True)
env = dict(os.environ); proc = subprocess.Popen(["bash", "-c", f"cd ~/dev/openclaw-challenge/silent-night/plugin; export PATH=$HOME/.local/node/bin:$HOME/.local/npm-global/bin:$PATH; . tools/env.sh; exec node tools/chat.cjs --port {P} --record {E}/video/{label}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def call(path, body=None, timeout=30):
    req = urllib.request.Request(f"http://127.0.0.1:{P}{path}", data=json.dumps(body or {}).encode() if body is not None or path != "/text" else None, method="POST" if path != "/text" else "GET")
    return urllib.request.urlopen(req, timeout=timeout).read().decode()
for _ in range(60):
    try: call("/text"); break
    except Exception: time.sleep(1)
call("/new", {}); time.sleep(3)
import threading
res = {}
def ask():
    try: res["r"] = call("/ask", {"prompt": prompt, "out": f"{E}/text/{label}.txt", "shot": f"{E}/shots/{label}-end.png", "max": maxs, "quiet": 40}, timeout=maxs + 120)
    except Exception as e: res["r"] = str(e)
t0 = time.time(); th = threading.Thread(target=ask); th.start()
cards = []; seen = 0
while th.is_alive():
    time.sleep(2)
    try: txt = call("/text")
    except Exception: continue
    n = txt.count("Allow once")
    if n and (time.time() - (cards[-1][0] if cards else 0)) > 6:
        call("/shot", {"shot": f"{E}/shots/{label}-card{len(cards)+1}.png"})
        title = [l for l in txt.split("\n") if l.startswith("Allow ") and l.endswith("?")][-1:] 
        cards.append((time.time(), time.time() - t0, title)); time.sleep(2)
        try: call("/click", {"text": "Allow once" if decision == "allow" else "Deny"})
        except Exception: pass
th.join(); call("/quit", {}); time.sleep(3)
out = {"label": label, "cards": [{"at_s": round(c[1]), "title": c[2]} for c in cards], "decision": decision, "result": res.get("r"), "wall_s": round(time.time() - t0)}
open(f"{E}/runs.log", "a").write(json.dumps(out) + "\n"); print(json.dumps(out))
