#!/bin/sh
# Stand-in for room/door-open.sh <port>: records the call.
echo "open $1 room=$SILENT_NIGHT_ROOM" >> "$STAND_IN_LOG"
