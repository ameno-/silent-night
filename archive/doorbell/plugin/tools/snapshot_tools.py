#!/usr/bin/env python3
"""Copy only tool names and read paths from the room agent's live transcript before close.
Usage: snapshot_tools.py <agent db> <out json>
Never copies message text, note text, commands or tool output."""
import json, sqlite3, sys

db, out = sys.argv[1], sys.argv[2]
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
calls, counts = [], {}
for seq, raw in con.execute("select seq,event_json from transcript_events where event_json is not null order by seq"):
    try:
        ev = json.loads(raw)
    except Exception:
        continue
    msg = ev.get("message") if isinstance(ev, dict) else None
    content = msg.get("content") if isinstance(msg, dict) else None
    if not isinstance(content, list):
        continue
    for item in content:
        if not isinstance(item, dict) or item.get("type") != "toolCall":
            continue
        name = str(item.get("name") or "unknown")
        args = item.get("arguments") if isinstance(item.get("arguments"), dict) else {}
        rec = {"seq": seq, "tool": name}
        for k in ("filePath", "path", "file_path"):
            if isinstance(args.get(k), str):
                rec["filePath"] = args[k]
                break
        calls.append(rec)
        counts[name] = counts.get(name, 0) + 1
with open(out, "w", encoding="utf-8") as f:
    json.dump({"counts": counts, "calls": calls}, f, indent=2)
    f.write("\n")
