#!/usr/bin/env python3
"""Create a clean OpenClaw state/config for recording the room.

  python3 plugin/tools/demo_profile.py [--state DIR] [--port 18889] [--reset]

The clean profile has its own workspace and SQLite state (no old sessions), loopback-only
gateway with auth mode "none" (no token or other credential is created or copied), the same
local `vllm-local/inkling` provider and OpenShell/plugin settings as the host profile.
Run the Gateway with OPENCLAW_STATE_DIR/OPENCLAW_CONFIG_PATH pointing at this state, and
point plugin/tools/tax_room_run.py at it with TAX_ROOM_DAY_URL and TAX_ROOM_DAY_NO_TOKEN=1.
"""
import argparse
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
TAX_REPO = REPO.parent / "tax-estate-room"
HOST_CONFIG = Path.home() / ".openclaw" / "openclaw.json"

# Local llama.cpp endpoint on ai-lab-2 (read-only check: container "glimmer", 127.0.0.1:8814).
GLIMMER_PROVIDER = "local-glimmer"
GLIMMER_MODEL = "muse-glimmer-1.5-q4"
GLIMMER_REF = f"{GLIMMER_PROVIDER}/{GLIMMER_MODEL}"
GLIMMER_URL = "http://127.0.0.1:8814/v1"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", default=str(REPO / ".amp" / "in" / "clean-profile"))
    ap.add_argument("--port", type=int, default=18889)
    ap.add_argument("--reset", action="store_true", help="delete an existing clean-profile state directory first")
    args = ap.parse_args()
    state = Path(args.state).expanduser().resolve()
    if state.exists():
        if args.reset:
            shutil.rmtree(state)
        elif any(state.iterdir()):
            print(f"clean profile already exists at {state}; pass --reset to recreate it", file=sys.stderr)
            return 1
    state.mkdir(parents=True, exist_ok=True)
    os.chmod(state, 0o700)
    workspace = state / "workspace"
    workspace.mkdir(exist_ok=True)

    # The room agent's SQLite state and archive files live in tmpfs, not under the state dir on disk.
    # agentDir's basename must stay "agent" so OpenClaw puts the sibling sessions/ archives beside it.
    room_agent_state = Path("/dev/shm/silent-night/agents/room")
    room_agent_dir = room_agent_state / "agent"
    if args.reset:
        shutil.rmtree(room_agent_state, ignore_errors=True)
    room_agent_state.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(room_agent_state, 0o700)
    room_agent_dir.mkdir(exist_ok=True, mode=0o700)
    os.chmod(room_agent_dir, 0o700)
    # Some OpenClaw background paths still resolve <state>/agents/<id> directly, ignoring agentDir.
    # A symlink keeps both the agent DB and its sessions/ archives on tmpfs.
    state_agents = state / "agents"
    state_agents.mkdir(exist_ok=True)
    room_link = state_agents / "room"
    if room_link.is_symlink() or room_link.exists():
        if room_link.is_symlink():
            room_link.unlink()
        else:
            shutil.rmtree(room_link)
    room_link.symlink_to(room_agent_state)

    try:
        host = json.loads(HOST_CONFIG.read_text())
    except Exception as e:
        print(f"cannot read host config {HOST_CONFIG}: {type(e).__name__}", file=sys.stderr)
        return 1

    # Dedicated room workspace: standing instructions plus the publishable clean-room skills.
    room_ws = state / "room-workspace"
    (room_ws / "skills").mkdir(parents=True, exist_ok=True)
    shutil.copy2(REPO / "agent" / "workspace" / "AGENTS.md", room_ws / "AGENTS.md")
    for src in (REPO / "agent" / "workspace" / "skills" / "door", REPO / "agent" / "workspace" / "skills" / "wall-test"):
        if src.is_dir():
            shutil.copytree(src, room_ws / "skills" / src.name, dirs_exist_ok=True)
    for name in ("estate-planning-md", "year-end-tax-md"):
        src = TAX_REPO / "skills" / name
        if not src.is_dir():
            print(f"missing publishable skill {src}", file=sys.stderr)
            return 1
        shutil.copytree(src, room_ws / "skills" / name, dirs_exist_ok=True)

    provider = {
        "baseUrl": GLIMMER_URL,
        "api": "openai-completions",
        "auth": "none",
        "models": [{
            "id": GLIMMER_MODEL,
            "name": "Muse Glimmer 1.5 30B Q4 (local)",
            "contextWindow": 131072,
            "maxTokens": 32768,
            "input": ["text"],
            "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0},
            "reasoning": False,
        }],
    }

    host_plugins = host.get("plugins", {})
    entries = {}
    for name in ("openshell", "silent-night"):
        if name in (host_plugins.get("entries") or {}):
            entries[name] = host_plugins["entries"][name]
    # Keep the plugin enabled for the clean profile even if the host entry was disabled.
    entries.setdefault("silent-night", {"enabled": True})
    entries["silent-night"]["enabled"] = True
    entries["silent-night"].setdefault("hooks", {})["allowModelRequest"] = True
    entries["silent-night"]["hooks"]["allowConversationAccess"] = True
    load = {"paths": [str(REPO / "plugin" / "silent-night")]}

    config = {
        "plugins": {"entries": entries, "load": load},
        "agents": {
            "ownership": "explicit",
            "defaults": {
                "workspace": str(workspace),
                "models": {GLIMMER_REF: {}},
                "model": {"primary": GLIMMER_REF},
                "sandbox": {"mode": "all", "backend": "openshell", "scope": "session", "workspaceAccess": "rw"},
                "modelPolicy": {"allow": [GLIMMER_REF]},
            },
            "entries": {
                "main": {"name": "main", "workspace": str(workspace), "identity": {"name": "main"}},
                "room": {
                    "name": "room",
                    "workspace": str(room_ws),
                    "agentDir": str(room_agent_dir),
                    "identity": {"name": "room"},
                    "models": {GLIMMER_REF: {}},
                    "model": {"primary": GLIMMER_REF},
                    "modelPolicy": {"allow": [GLIMMER_REF]},
                    "memory": {"search": {"enabled": False}},
                    "sandbox": {
                        "mode": "all",
                        "backend": "ssh",
                        "scope": "session",
                        "workspaceAccess": "rw",
                        "ssh": {
                            "target": "sandbox@openshell-tax-room.default",
                            "command": str(REPO / "room" / "ssh.sh"),
                            "workspaceRoot": "/tmp/openclaw-room",
                            "strictHostKeyChecking": False,
                            "updateHostKeys": False,
                        },
                    },
                },
            },
        },
        "gateway": {
            "mode": "local",
            "port": args.port,
            "bind": "loopback",
            "auth": {"mode": "none"},
            "tailscale": {"mode": "off"},
        },
        "tools": {
            "profile": "full",
            "sandbox": {"tools": {"alsoAllow": ["silent-night"]}},
        },
        "models": {"mode": "merge", "providers": {GLIMMER_PROVIDER: provider}},
        "hooks": {"internal": {"entries": {"session-memory": {"enabled": False}}}},
    }
    config_path = state / "openclaw.json"
    config_path.write_text(json.dumps(config, indent=2) + "\n")
    os.chmod(config_path, 0o600)

    print(f"state={state}")
    print(f"config={config_path}")
    print(f"workspace={workspace}")
    print(f"room_workspace={room_ws}")
    print(f"room_agent_dir={room_agent_dir} (tmpfs)")
    print(f"model={GLIMMER_REF} @ {GLIMMER_URL}")
    print(f"url=http://127.0.0.1:{args.port}/")
    print("start: OPENCLAW_STATE_DIR=%s OPENCLAW_CONFIG_PATH=%s openclaw gateway --port %d" % (state, config_path, args.port))
    print("env for tax_room_run.py: TAX_ROOM_DAY_URL=http://127.0.0.1:%d/ TAX_ROOM_DAY_NO_TOKEN=1" % args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
