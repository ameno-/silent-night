#!/bin/bash
# Live, reduced events of the room, one JSON object per line, on stdout. Usage: room/events.sh [ROOM] [--from-start]
# Prints only: time (epoch ms), kind, disposition, rule, program, door state. Never a host, path, URL or command line.
# --from-start: may be started before the room exists; waits for it, then prints every event from its creation on.
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
FROM_START=0
for a in "$@"; do case "$a" in --from-start) FROM_START=1;; -*) die "unknown option $a";; *) ROOM_NAME=$a;; esac; done
export ROOM_NAME DOOR_PORT=${SILENT_NIGHT_DOOR_PORT:-19002} FWD_PORT FROM_START
exec python3 -I "$ROOM_DIR/events.py"
