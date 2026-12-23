#!/bin/bash
# Open the sealed room. Usage: SILENT_NIGHT_ROOM=name room/up.sh [--disk] [DOCS_DIR]
#   default  memory mode: /room, /tmp, /sandbox/docs and /sandbox/outbox are tmpfs, nothing of the room reaches the disk
#   --disk   disk-backed room (only for sweep.sh --control, which must find its canary)
# Running it again with the same arguments changes nothing.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
# a failure ends with one plain line on stderr and a non-zero exit (details: $STATE/create.log)
trap 'echo "error: room $ROOM_NAME did not open (step failed at up.sh line $LINENO)" >&2' ERR
MODE=memory; DOCS=""; TOOL_ONLY=${SILENT_NIGHT_TOOL_ONLY:-0}
for a in "$@"; do case "$a" in --disk) MODE=disk;; --tool-only) TOOL_ONLY=1;; -*) die "unknown option $a";; *) DOCS=$(cd "$a" 2>/dev/null && pwd) || die "no such directory: $a";; esac; done
# The private room runs tool-only: the host Gateway calls the model, so the sandbox has no
# network rules at all. The older room runs its own Gateway and needs the model rule.
POLICY="$ROOM_DIR/policy/room.yaml"
[ "$TOOL_ONLY" = 1 ] && POLICY="$ROOM_DIR/policy/room-tool-only.yaml"

if [ "$TOOL_ONLY" = 0 ]; then
  curl -s -m 3 "http://$MODEL_ADDR/v1/models" >/dev/null || die "model server not answering on $MODEL_ADDR"
fi
docker info >/dev/null 2>&1 || die "cannot reach Docker"
for i in 1 2 3 4 5; do openshell status 2>/dev/null | grep -q Connected && break; sleep 2; done  # the status call is sometimes slow
openshell status 2>/dev/null | grep -q Connected || die "OpenShell gateway not connected (systemctl --user start openshell-gateway)"
grep -q 'ocsf_log' ~/.config/openshell/gateway.toml || die "gateway.toml has no [openshell.gateway.ocsf_log] sink (see README)"
# at info the gateway's journal keeps a preview of every exec command; the room's claim needs warn or quieter
case "$(gw_level)" in warn|error|off) ;; *) [ "${SILENT_NIGHT_ALLOW_INFO:-}" = 1 ] || die "gateway log_level is '$(gw_level)' in $GW_TOML; at info the journal keeps previews of exec commands, so set log_level = \"warn\" and restart openshell-gateway";; esac
gw_level_applied || die "$GW_TOML changed after the gateway started; restart openshell-gateway so the log level takes effect"
umask 077; mkdir -p "$STATE" "$AUDIT_DIR"
printf '%s\n' "$ROOM_NAME" > /dev/shm/silent-night-room-active

# Optional extra mounts, set by the caller: the reference pack, the calculator, and the room's skills.
PACK="${SILENT_NIGHT_PACK_DIR:-}"; CALC="${SILENT_NIGHT_CALC_DIR:-}"; SKILLS="${SILENT_NIGHT_SKILL_DIRS:-}"
WANT="$MODE|$TOOL_ONLY|$DOCS|$PACK|$CALC|$SKILLS"
if room_ready && [ -f "$STATE/want" ] && [ "$(cat "$STATE/want")" = "$WANT" ] && alive "$(pidof_file "$STATE/create.pid")" && { [ "$TOOL_ONLY" = 1 ] || [ "$(ui_code)" = 200 ]; }; then
  [ -s "$STATE/ssh_config" ] || { openshell sandbox ssh-config "$ROOM_NAME" >"$STATE/ssh_config" 2>/dev/null && chmod 600 "$STATE/ssh_config"; }
  echo "room '$ROOM_NAME' is already up ($MODE mode)"; "$ROOM_DIR/status.sh"; exit 0
fi
if room_exists || [ -f "$STATE/want" ]; then echo "found a different or partial room; closing it first"; "$ROOM_DIR/down.sh" >/dev/null; mkdir -p "$STATE"; fi

# image
docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "building $IMAGE (first time only)"; docker build -q -t "$IMAGE" "$ROOM_DIR/image" >/dev/null; }

# model forwarder: the room cannot use loopback, so it reaches the model through docker0.
# Tool-only rooms (the private room UI) call the local model from the host Gateway instead.
if [ "$TOOL_ONLY" = 0 ]; then
  if ! (ss -ltn "sport = :$FWD_PORT" | grep -q "$FWD_ADDR:$FWD_PORT"); then
    setsid nohup python3 -I "$ROOM_DIR/fwd.py" >"$STATE/fwd.log" 2>&1 & echo $! >"$STATE/fwd.pid"; sleep 1
  fi
  ss -ltn "sport = :$FWD_PORT" | grep -q "$FWD_ADDR:$FWD_PORT" || die "forwarder is not listening on $FWD_ADDR:$FWD_PORT"
  [ -s "$STATE/fwd.pid" ] || echo "note: forwarder was already running (not started by up.sh); down.sh will leave it"
fi

# create the room; the create process stays alive and holds the loopback forward for the Control UI
DRV=()
if [ "$MODE" = memory ]; then
  DRV=(--driver-config-json '{"docker":{"mounts":[
    {"type":"tmpfs","target":"/room","size_bytes":2147483648,"mode":511},
    {"type":"tmpfs","target":"/tmp","size_bytes":1073741824,"mode":1023},
    {"type":"tmpfs","target":"/sandbox/docs","size_bytes":536870912,"mode":511},
    {"type":"tmpfs","target":"/sandbox/outbox","size_bytes":67108864,"mode":1023},
    {"type":"tmpfs","target":"/sandbox/pack","size_bytes":268435456,"mode":511},
    {"type":"tmpfs","target":"/sandbox/calc","size_bytes":134217728,"mode":511}]}}')
fi
# core dumps off for the room's processes (ulimit -c 0 is inherited by the Gateway and everything it spawns)
if [ "$TOOL_ONLY" = 1 ]; then
  # The host OpenClaw room agent executes tools here over SSH; no second Gateway and no UI port.
  CMD=(sh -c 'ulimit -c 0; exec sleep infinity')
  FWD_ARGS=()
else
  CMD=(sh -c 'ulimit -c 0; exec /opt/room/boot.sh')
  # another UI port (a second room for sweep.sh): same start command with that port
  [ "$UI_PORT" = 18790 ] || CMD=(sh -c "ulimit -c 0; export HOME=/room TMPDIR=/tmp; cd /room; while [ ! -f /room/.openclaw/openclaw.json ]; do sleep 1; done; exec openclaw gateway run --port $UI_PORT")
  FWD_ARGS=(--forward "$UI_PORT")
fi
echo "$WANT" >"$STATE/want"
setsid nohup openshell sandbox create --name "$ROOM_NAME" --from "$IMAGE" --policy "$POLICY" \
  "${DRV[@]}" "${FWD_ARGS[@]}" --no-tty -- "${CMD[@]}" >"$STATE/create.log" 2>&1 &
echo $! >"$STATE/create.pid"
for i in $(seq 1 90); do room_ready && break; alive "$(cat "$STATE/create.pid")" || die "sandbox create exited (see $STATE/create.log)"; sleep 1; done
room_ready || die "room not Ready after 90 s"

# no swap for the room: memory-swap equal to memory means the containers' cgroup may not swap (tmpfs pages count as the container's memory)
for c in $(docker ps --format '{{.Names}}' | grep "^openshell-default--$ROOM_NAME-"); do
  docker update --memory "$ROOM_MEM" --memory-swap "$ROOM_MEM" "$c" >/dev/null || die "could not set the memory limit on $c"
done

# settings: advisor off, no full-record stderr copy (it would land in Docker's on-disk log)
openshell settings set "$ROOM_NAME" --key agent_policy_proposals_enabled --value false >/dev/null
openshell settings set "$ROOM_NAME" --key ocsf_json_enabled --value false >/dev/null

# Documents and the door helper go in as root-owned, read-only files, before any agent runs.
# OpenShell starts the workload with every capability dropped, so `docker exec -u 0` cannot
# reach /sandbox (owned by the sandbox user). Host root writes through the container's
# /proc/<pid>/root instead, straight into the tmpfs mounts; nothing lands on the disk.
C=$(docker ps --format '{{.Names}}' | grep "^openshell-default--$ROOM_NAME-" | grep -v supervisor | head -1 || true)
[ -n "$C" ] || die "the room's sandbox container was not found"
CPID=$(docker inspect -f '{{.State.Pid}}' "$C")
[[ "$CPID" =~ ^[1-9][0-9]*$ ]] || die "the room's sandbox container has no host pid"
R=/proc/$CPID/root
sudo -n true 2>/dev/null || die "passwordless sudo is needed to put the documents into the room"
copy_ro() { # copy_ro SRC_DIR DST_IN_CONTAINER
  [ -n "$1" ] && [ -d "$1" ] || return 0
  sudo -n mkdir -p "$R$2" && sudo -n cp -r --no-preserve=all "$1"/. "$R$2"/ || die "could not copy $1 into the room"
  sudo -n find "$R$2" -name '__pycache__' -prune -exec rm -rf {} + 2>/dev/null || true
  sudo -n chown -R root:root "$R$2" && sudo -n chmod -R u=rwX,go=rX "$R$2" || die "could not protect $2 in the room"
}
[ -z "$DOCS" ] || copy_ro "$DOCS" /sandbox/docs
copy_ro "$PACK" /sandbox/pack
copy_ro "$CALC" /sandbox/calc
HELPER="$ROOM_DIR/../door/send_note.py"
if [ -f "$HELPER" ]; then
  sudo -n install -d -m 755 -o root -g root "$R/sandbox/door" \
    && sudo -n install -m 755 -o root -g root "$HELPER" "$R/sandbox/door/send_note.py" \
    || die "could not copy the door helper"
fi

if [ "$TOOL_ONLY" = 1 ]; then
  # OpenClaw's SSH sandbox backend uses this config through room/ssh.sh. It connects as sandbox
  # through OpenShell's own forwarder/proxy, so no port or credential is printed here.
  openshell sandbox ssh-config "$ROOM_NAME" >"$STATE/ssh_config" || die "could not read the sandbox SSH config"
  chmod 600 "$STATE/ssh_config"
  echo "room '$ROOM_NAME' is up (tool-only memory mode)"; "$ROOM_DIR/status.sh"
  [ -z "$(swap_note)" ] || swap_note >&2
  exit 0
fi

# config with a fresh token, documents, helper. Upload does not go through ExecSandbox.
TOKEN=$(openssl rand -hex 24); echo "$TOKEN" >"$STATE/token"
sed "s/@TOKEN@/$TOKEN/; s/@PORT@/$UI_PORT/" "$ROOM_DIR/config/openclaw.json.tmpl" >"$STATE/openclaw.json"
# the agent's workspace (AGENTS.md and skills); upload does not go through ExecSandbox
WS="$ROOM_DIR/../agent/workspace"
[ ! -d "$WS" ] || openshell sandbox upload "$ROOM_NAME" "$WS" /room --no-git-ignore >/dev/null 2>&1
# the room's own skills (each directory becomes /room/workspace/skills/<name>)
if [ -n "$SKILLS" ]; then
  for d in ${SKILLS//:/ }; do
    [ -d "$d" ] || die "no such skill directory: $d"
    # the derived skills are not publishable and must never reach a room
    case "$d" in *private-derived-skills*) die "refusing to copy $d: those skills are not publishable";; esac
    openshell sandbox upload "$ROOM_NAME" "$d" /room/workspace/skills --no-git-ignore >/dev/null 2>&1 || die "could not upload the skill $d"
  done
fi
# The calculator also goes into the workspace: the agent's working directory is the workspace, and
# `python3 -m calc` only resolves when the package is on the path (PYTHONPATH is not passed to exec).
if [ -n "$CALC" ] && [ -d "$CALC" ]; then
  STAGE=$(mktemp -d /dev/shm/stage.XXXXXX); trap 'rm -rf "$STAGE"' EXIT
  mkdir -p "$STAGE/calc" && cp -r "$CALC"/. "$STAGE/calc"/ && find "$STAGE/calc" -name '__pycache__' -prune -exec rm -rf {} + 2>/dev/null || true
  openshell sandbox upload "$ROOM_NAME" "$STAGE/calc" /room/workspace --no-git-ignore >/dev/null 2>&1 || die "could not upload the calculator"
  rm -rf "$STAGE"; trap - EXIT
fi
openshell sandbox upload "$ROOM_NAME" "$STATE/openclaw.json" /room/.openclaw/openclaw.json --no-git-ignore >/dev/null 2>&1
rm -f "$STATE/openclaw.json"

for i in $(seq 1 60); do [ "$(ui_code)" = 200 ] && break; sleep 1; done
[ "$(ui_code)" = 200 ] || die "Control UI did not answer on 127.0.0.1:$UI_PORT"
echo "room '$ROOM_NAME' is up ($MODE mode)"; "$ROOM_DIR/status.sh"
[ -z "$(swap_note)" ] || swap_note >&2
