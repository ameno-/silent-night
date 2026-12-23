#!/bin/bash
# Close the room and stop everything up.sh started. Usage: room/down.sh [--wipe-audit]
#   --wipe-audit  also empty the RAM audit file (the gateway keeps it open, so it is truncated, not removed)
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
WIPE=0; [ "${1:-}" = --wipe-audit ] && WIPE=1
pid=$(pidof_file "$STATE/create.pid"); alive "$pid" && kill "$pid" 2>/dev/null
openshell forward stop "$UI_PORT" "$ROOM_NAME" >/dev/null 2>&1 || true
if room_exists; then
  openshell sandbox delete "$ROOM_NAME" >/dev/null 2>&1
  for i in $(seq 1 30); do room_exists || break; sleep 1; done
fi
room_exists && { echo "room '$ROOM_NAME' still present after 30 s" >&2; exit 1; }
pid=$(pidof_file "$STATE/fwd.pid"); alive "$pid" && kill "$pid" 2>/dev/null
rm -rf "$STATE"
if [ -f /dev/shm/silent-night-room-active ] && [ "$(cat /dev/shm/silent-night-room-active 2>/dev/null)" = "$ROOM_NAME" ]; then
  rm -f /dev/shm/silent-night-room-active
fi
[ "$WIPE" = 1 ] && [ -f "$AUDIT_FILE" ] && : >"$AUDIT_FILE"
echo "room '$ROOM_NAME' closed; forwarder, create process and RAM state removed"
