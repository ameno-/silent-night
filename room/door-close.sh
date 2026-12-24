#!/bin/bash
# Close the door. Usage: room/door-close.sh
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
door_present() {
  local policy
  policy=$(openshell sandbox get "$ROOM_NAME" --policy-only) || die "cannot read the live policy"
  python3 -I -c 'import sys, yaml
p = yaml.safe_load(sys.stdin)
if not isinstance(p, dict) or not isinstance(p.get("network_policies"), dict): sys.exit(2)
sys.exit(0 if "door" in p["network_policies"] else 3)' <<<"$policy"
  case $? in 0) return 0;; 3) return 1;; *) die "cannot verify the live policy";; esac
}
door_present || { echo "door already closed"; exit 0; }
openshell policy update "$ROOM_NAME" --remove-rule door --wait >/dev/null || die "could not remove the door rule"
door_present && die "door rule still present after removal"
echo "door closed"
