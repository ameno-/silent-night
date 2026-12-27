#!/bin/bash
# Stop the model forwarder on 172.17.0.1:18811, however it was started (up.sh, or by hand with no pid file).
# Rooms lose their model until up.sh (or fwd.py) starts it again. Usage: room/forwarder-stop.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
pid=$(ss -ltnp "sport = :$FWD_PORT" 2>/dev/null | awk -v a="$FWD_ADDR:$FWD_PORT" '$4==a' | sed -n 's/.*pid=\([0-9]*\).*/\1/p' | head -1)
[ -n "$pid" ] || { echo "nothing is listening on $FWD_ADDR:$FWD_PORT"; exit 0; }
tr '\0' ' ' </proc/$pid/cmdline | grep -q 'fwd.py' || die "pid $pid listens on $FWD_ADDR:$FWD_PORT but is not fwd.py; not touching it"
kill "$pid" && echo "forwarder (pid $pid) stopped"
