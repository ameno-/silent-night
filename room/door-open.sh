#!/bin/bash
# Open the door: let /usr/bin/python3.12 in the room POST to /note on host.openshell.internal:PORT, nothing else.
# Usage: room/door-open.sh [PORT]   (default 19002). Refuses unless the prover says within_boundary.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
PORT=${1:-19002}; [[ "$PORT" =~ ^[0-9]+$ ]] || die "port must be a number"
room_ready || die "room '$ROOM_NAME' is not up"
W=$(mktemp -d "$STATE/door.XXXXXX" 2>/dev/null || mktemp -d /dev/shm/door.XXXXXX); trap 'rm -rf "$W"' EXIT
openshell sandbox get "$ROOM_NAME" --policy-only >"$W/live.yaml" || die "cannot read the room's policy"
if grep -qE '^  door:' "$W/live.yaml"; then
  grep -qE "port: $PORT\$" "$W/live.yaml" && { echo "door already open on port $PORT"; exit 0; }
  die "door is open on another port; run door-close.sh first"
fi
python3 -I "$ROOM_DIR/policy_door.py" "$W/live.yaml" "$W/candidate.yaml" "$PORT" || die "could not build the candidate policy"
BASE_POLICY="$ROOM_DIR/policy/room.yaml"
if [ -f "$STATE/want" ] && [ "$(cut -d'|' -f2 "$STATE/want" 2>/dev/null)" = 1 ]; then
  BASE_POLICY="$ROOM_DIR/policy/room-tool-only.yaml"
fi
python3 -I "$ROOM_DIR/policy_door.py" "$BASE_POLICY" "$W/boundary.yaml" "$PORT"
out=$(openshell-prover check "$W/candidate.yaml" --boundary "$W/boundary.yaml" 2>&1); rc=$?
echo "$out" | grep -E '^(result|coverage):' >&2
if [ $rc -ne 0 ] || ! echo "$out" | grep -qx 'result: within_boundary'; then
  echo "refused: the policy with the door is not within_boundary" >&2
  echo "$out" | grep -E '^counterexample' | sed -E 's/(host=)[^ ]+/\1<host>/; s/(path=)[^ ]+/\1<path>/' >&2
  exit 1
fi
openshell policy set "$ROOM_NAME" --policy "$W/candidate.yaml" --wait >/dev/null || die "policy set failed"
echo "door open: python3.12 may POST /note to host port $PORT"
