#!/bin/bash
# Host pre-flight check for the sealed room. Usage: room/preflight.sh [ROOM] [--receipt|--fixes]
# No root, no changes: reads /proc/swaps, /sys/power/state, and the room containers' /proc limits.
set -uo pipefail
ROOM=${1:-${SILENT_NIGHT_ROOM:-tax-room}}
if [ $# -gt 0 ]; then shift; fi
exec python3 -I "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/preflight.py" --room "$ROOM" "$@"
