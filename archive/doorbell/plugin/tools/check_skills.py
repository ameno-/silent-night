#!/usr/bin/env python3
"""Check the room's standing instructions and door skill name room_door_request and forbid outbox moves."""
from pathlib import Path
root = Path(__file__).resolve().parents[2]
agents = (root / "agent/workspace/AGENTS.md").read_text()
door = (root / "agent/workspace/skills/door/SKILL.md").read_text()
problems = []
for name, text in (("AGENTS.md", agents), ("door/SKILL.md", door)):
    if "room_door_request" not in text:
        problems.append(f"{name} does not name room_door_request")
    if "/sandbox/outbox" in text:
        problems.append(f"{name} mentions /sandbox/outbox")
for bad in ("The door is opened by the owner from outside", "You cannot open it"):
    if bad in door:
        problems.append(f"door/SKILL.md still says: {bad}")
if "Open the room's door for one note." not in door:
    problems.append("door/SKILL.md does not quote the owner's door request")
if "room_door_request" not in door or "call `room_door_request` directly" not in door:
    problems.append("door/SKILL.md does not tell the agent to call room_door_request directly")
if problems:
    print("FAIL: " + "; ".join(problems))
    raise SystemExit(1)
print("PASS: AGENTS.md and door/SKILL.md name room_door_request; no /sandbox/outbox move instruction")
