#!/bin/sh
# Stand-in for room/up.sh <docs>: records the call; a directory named "broken" fails with one line.
echo "up $1 room=$SILENT_NIGHT_ROOM" >> "$STAND_IN_LOG"
case "$1" in *broken) echo "model server not answering on 127.0.0.1:1" >&2; exit 1;; esac
