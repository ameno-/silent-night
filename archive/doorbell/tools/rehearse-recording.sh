#!/bin/sh
# Rehearses the whole recording chain against stand-ins (no real room): a daemon fed scripted lines, the recorder on its
# live page and a stand-in chat screen, then the video and the alignment check. About 2 minutes.
#   tools/rehearse-recording.sh OUTDIR     needs node, headless Chromium (see README) and a static ffmpeg
set -e
OUT=${1:?usage: rehearse-recording.sh OUTDIR}
HERE=$(cd "$(dirname "$0")/.." && pwd)
FFMPEG=${SILENT_NIGHT_FFMPEG:-$HERE/../tools/ffmpeg}
PORT=${PORT:-18798}
if ss -ltn | grep -q ":$PORT "; then echo "port $PORT is busy (an old daemon?)" >&2; exit 1; fi
mkdir -p "$OUT"; HOME_DIR=$(mktemp -d)
export STAND_IN_LOG="$HOME_DIR/calls.log" SILENT_NIGHT_FFMPEG="$FFMPEG"
ev() { printf '{"time":1,"kind":"net","disposition":"%s","rule":"%s","program":"%s"}\n' "$1" "$2" "$3"; }
{
  sleep 6;  ev allowed local_model node
  sleep 6;  ev denied other curl
  sleep 12; ev allowed local_model node; ev allowed local_model node
  sleep 6;  ev denied other python3
  sleep 12
} | "$HERE/bin/doorbelld" --room rehearsal --stdin --port "$PORT" --door-port 19798 --home "$HOME_DIR" --room-dir "$HERE/test/stand-in-room" > "$OUT/daemon.log" 2>&1 &
DAEMON=$!
sleep 1
(sleep 52; "$HERE/bin/doorbell" close-room --port "$PORT" --home "$HOME_DIR" > /dev/null) &
node "$HERE/tools/record-session.mjs" --out "$OUT" --port "$PORT" --chat-url "file://$HERE/test/stand-in-chat/index.html" --seconds 90
node "$HERE/tools/compose-video.mjs" "$OUT" "$FFMPEG"
node "$HERE/tools/check-alignment.mjs" "$OUT" "$FFMPEG"
kill "$DAEMON" 2>/dev/null || true
