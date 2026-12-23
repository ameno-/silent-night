#!/usr/bin/env python3
"""Create a clean OpenClaw state/config for recording the room.

  python3 plugin/tools/demo_profile.py [--state DIR] [--port 18889] [--reset]

The clean profile has its own workspace and SQLite state (no old sessions), loopback-only
gateway with auth mode "none" (no token or other credential is created or copied), the same
local `vllm-local/inkling` provider and OpenShell/plugin settings as the host profile.
Run the Gateway with OPENCLAW_STATE_DIR/OPENCLAW_CONFIG_PATH pointing at this state, and
point plugin/tools/tax_room_run.py at it with TAX_ROOM_DAY_URL and TAX_ROOM_DAY_NO_TOKEN=1.

With --hosted the profile points the room agent at a hosted model reached through a
host-side proxy (the proxy holds the key; the profile carries no credential), names the
fallback model, keeps the host-side web tools away from the room agent so OpenShell is
what refuses an outbound request, and writes the room's own plugin settings. The plugin's
default (a local model) is unchanged.
"""
import argparse
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
TAX_REPO = Path(os.environ["TAX_REPO"]).expanduser().resolve() if os.environ.get("TAX_REPO") else REPO.parent / "tax-estate-room"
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
    ap.add_argument("--provider", default=GLIMMER_PROVIDER, help="provider id for the room's model")
    ap.add_argument("--base-url", default=GLIMMER_URL, help="base URL the provider is reached at")
    ap.add_argument("--primary", default=GLIMMER_REF, help="primary model ref for the room agent")
    ap.add_argument("--fallback", default="", help="fallback model ref for the room agent")
    ap.add_argument("--hosted", action="store_true",
                    help="the room's model runs off this machine: hosted labels, no host web tools in the room")
    ap.add_argument("--room-name", default="tax-room-video", help="name of the sealed room's sandbox")
    ap.add_argument("--room-ui-port", type=int, default=18790, help="the room's own Control UI port")
    ap.add_argument("--door-port", type=int, default=19002, help="host port the room's one-note door listens on")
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
    room_agent_state = Path("/dev/shm/silent-night-video/agents/room")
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

    # The provider the room agent calls. With --hosted it is a proxy on this
    # machine that holds the provider key, so this file carries no credential.
    def model_row(ref, label):
        model_id = ref.split("/", 1)[1] if "/" in ref else ref
        return {
            "id": model_id,
            "name": label,
            "contextWindow": 131072,
            "maxTokens": 32768,
            "input": ["text"],
            "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0},
            "reasoning": True,
        }

    def hosted_label(ref):
        model_id = ref.split("/", 1)[1] if "/" in ref else ref
        known = {"group/deepseek-v4.1-flash": "DeepSeek V4.1 Flash"}
        leaf = model_id.rsplit("/", 1)[-1]
        name = known.get(model_id) or " ".join(p.capitalize() for p in leaf.replace("_", "-").split("-")) or model_id
        return f"{name} (hosted via Magpie)"

    primary_id = args.primary.split("/", 1)[1] if "/" in args.primary else args.primary
    fallback_id = args.fallback.split("/", 1)[1] if args.fallback and "/" in args.fallback else ""
    if args.hosted:
        rows = [model_row(args.primary, hosted_label(args.primary))]
        if fallback_id:
            rows.append(model_row(args.fallback, hosted_label(args.fallback)))
    else:
        rows = [{
            "id": GLIMMER_MODEL,
            "name": "Muse Glimmer 1.5 30B Q4 (local)",
            "contextWindow": 131072,
            "maxTokens": 32768,
            "input": ["text"],
            "cost": {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0},
            "reasoning": False,
        }]
    provider = {
        "baseUrl": args.base_url,
        "api": "openai-completions",
        "auth": "none",
        "models": rows,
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
    # The plugin's own settings for this profile: which room scripts and
    # documents to use, and where the room's model runs.
    plugin_config = entries["silent-night"].setdefault("config", {})
    plugin_config["roomName"] = args.room_name
    plugin_config["roomDir"] = str(REPO / "room")
    plugin_config["roomDocs"] = str(TAX_REPO / "household")
    plugin_config["roomPack"] = str(TAX_REPO / "pack")
    plugin_config["roomCalc"] = str(TAX_REPO / "calc")
    plugin_config["roomSkills"] = "%s:%s" % (TAX_REPO / "skills" / "estate-planning-md",
                                               TAX_REPO / "skills" / "year-end-tax-md")
    plugin_config["roomUiPort"] = args.room_ui_port
    plugin_config["doorPort"] = args.door_port
    if args.hosted:
        # The room says where its model runs. "hosted" is the explicit demo
        # setting; the plugin's default (a local model) is unchanged.
        plugin_config["modelHosting"] = "hosted"
    load = {"paths": [str(REPO / "plugin" / "silent-night")]}

    # The room agent's models. With --hosted these are the hosted refs and the
    # fallback is listed, so the picker offers both and the Gateway falls back.
    if args.hosted:
        room_models = {args.primary: {}, args.fallback: {}} if args.fallback else {args.primary: {}}
        room_model = {"primary": args.primary}
        if args.fallback:
            room_model["fallbacks"] = [args.fallback]
        room_allow = [args.primary] + ([args.fallback] if args.fallback else [])
    else:
        room_models = {GLIMMER_REF: {}}
        room_model = {"primary": GLIMMER_REF}
        room_allow = [GLIMMER_REF]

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
                    "models": room_models,
                    "model": room_model,
                    "modelPolicy": {"allow": room_allow},
                    "memory": {"search": {"enabled": False}},
                    # Host-side web tools run in the Gateway process, outside the
                    # room, so they would answer the fifth prompt instead of the
                    # wall refusing it. The room agent does not get them.
                    "tools": ({"deny": ["web_fetch", "web_search", "github_read",
                                        "github_search", "github_publish"]}
                              if args.hosted else {}),
                    "sandbox": {
                        "mode": "all",
                        "backend": "ssh",
                        "scope": "session",
                        "workspaceAccess": "rw",
                        "ssh": {
                            "target": f"sandbox@openshell-{args.room_name}.default",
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
        "models": {"mode": "merge", "providers": {args.provider: provider}},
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
    print(f"model={args.primary} @ {args.base_url}" + (f" (fallback {args.fallback})" if args.fallback else ""))
    print(f"url=http://127.0.0.1:{args.port}/")
    print("start: OPENCLAW_STATE_DIR=%s OPENCLAW_CONFIG_PATH=%s openclaw gateway --port %d" % (state, config_path, args.port))
    print("env for tax_room_run.py: TAX_ROOM_DAY_URL=http://127.0.0.1:%d/ TAX_ROOM_DAY_NO_TOKEN=1" % args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
