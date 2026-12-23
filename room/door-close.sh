#!/bin/bash
# Close the door. Usage: room/door-close.sh
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
room_ready || { echo "door already closed"; exit 0; }
openshell sandbox get "$ROOM_NAME" --policy-only | grep -qE '^  door:' || { echo "door already closed"; exit 0; }
openshell policy update "$ROOM_NAME" --remove-rule door --wait >/dev/null || die "could not remove the door rule"
echo "door closed"
