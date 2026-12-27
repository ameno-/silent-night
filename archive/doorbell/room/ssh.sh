#!/bin/bash
# SSH transport for OpenClaw's SSH sandbox backend. OpenClaw calls its SSH command with
#   <command> -F <openclaw config> [-tt|-T] [-o ...] <host> <remote command>
# The generated config cannot carry OpenShell's ProxyCommand, so ignore it and use the
# sandbox's own OpenShell ssh config, written by up.sh into RAM state.
# OpenClaw's SSH backend runs this command without the plugin's environment. When only one
# room is open, up.sh leaves its name in a host-RAM pointer for this wrapper to find.
if [ -z "${SILENT_NIGHT_ROOM:-}" ] && [ -z "${ROOM_NAME:-}" ] && [ -s /dev/shm/silent-night-room-active ]; then
  active=$(cat /dev/shm/silent-night-room-active 2>/dev/null || true)
  case "$active" in *[!A-Za-z0-9._-]*|"") ;; *) SILENT_NIGHT_ROOM=$active ;; esac
fi
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
CFG="$STATE/ssh_config"
[ -s "$CFG" ] || die "no SSH config for room '$ROOM_NAME' (is the room open?)"
HOST=$(awk '/^Host /{print $2; exit}' "$CFG")
[ -n "$HOST" ] || die "the room SSH config names no host"

args=()
while [ $# -gt 0 ]; do
  case "$1" in
    -F) shift 2 ;;                     # OpenClaw's generated HostName/Port config; not OpenShell's proxy
    openclaw-sandbox) args+=("$HOST"); shift ;;
    *) args+=("$1"); shift ;;
  esac
done
exec ssh -F "$CFG" "${args[@]}"
