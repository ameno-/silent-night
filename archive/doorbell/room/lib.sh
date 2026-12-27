# Shared settings for the room scripts. Source it; do not run it.
ROOM_NAME=${SILENT_NIGHT_ROOM:-${ROOM_NAME:-silent-room}}
ROOM_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STATE=/dev/shm/silent-night-room        # RAM only: pids, token, rendered config
[ "$ROOM_NAME" = silent-room ] || STATE=$STATE-$ROOM_NAME   # another room name gets its own state
AUDIT_DIR=/dev/shm/openshell-audit      # gateway ocsf_log path (see README)
AUDIT_FILE=$AUDIT_DIR/gateway-ocsf.jsonl
IMAGE=silent-night/room:1
UI_PORT=${SILENT_NIGHT_UI_PORT:-18790}
FWD_ADDR=172.17.0.1; FWD_PORT=18811; MODEL_ADDR=127.0.0.1:8811
export PATH=$HOME/.local/node/bin:$HOME/.local/npm-global/bin:$PATH

die(){ echo "error: $*" >&2; exit 1; }
alive(){ [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null; }
pidof_file(){ [ -f "$1" ] && cat "$1" || true; }
room_exists(){ openshell sandbox list 2>/dev/null | awk -v n="$ROOM_NAME" '$1==n{f=1} END{exit !f}'; }
room_ready(){ openshell sandbox list 2>/dev/null | awk -v n="$ROOM_NAME" '$1==n && /Ready/{f=1} END{exit !f}'; }
ui_code(){ curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:$UI_PORT/" 2>/dev/null || true; }
ROOM_MEM=${SILENT_NIGHT_ROOM_MEM:-6g}   # memory limit of the room's containers; memory-swap is set to the same value, so the room gets no swap

# Gateway log level as configured, and whether the running gateway started after the file was last changed.
GW_TOML=${GW_TOML:-$HOME/.config/openshell/gateway.toml}
gw_level(){ sed -n 's/^log_level *= *"\(.*\)"/\1/p' "$GW_TOML" 2>/dev/null | head -1; }
gw_level_applied(){ # the running gateway has read the current file
  local t; t=$(systemctl --user show openshell-gateway -p ActiveEnterTimestampMonotonic --value 2>/dev/null) || return 0
  [ -n "$t" ] && [ "$t" != 0 ] || return 0
  local up_s=$(( $(awk '{print int($1)}' /proc/uptime) - t/1000000 )) age_s=$(( $(date +%s) - $(stat -c %Y "$GW_TOML") ))
  [ "$age_s" -ge "$up_s" ]
}
# One plain line when the host has swap that is not encrypted (empty when there is none or it is encrypted).
swap_note(){
  local f t d
  while read -r f t _; do
    case "$f" in Filename|/dev/zram*) continue;; esac
    d=$f; [ "$t" = file ] && d=$(findmnt -no SOURCE -T "$f")
    lsblk -slno TYPE "$d" 2>/dev/null | grep -qx crypt && continue
    echo "warning: this host has swap on that is not encrypted ($f), so anything the host holds in RAM can reach the disk; the no-trace claim needs swap off or encrypted"; return
  done </proc/swaps
}
