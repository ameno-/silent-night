#!/bin/sh
# Constant start command for the room. Waits for up.sh to upload the config, then runs the OpenClaw Gateway.
export HOME=/room TMPDIR=/tmp
cd /room
while [ ! -f /room/.openclaw/openclaw.json ]; do sleep 1; done
exec openclaw gateway run --port 18790
