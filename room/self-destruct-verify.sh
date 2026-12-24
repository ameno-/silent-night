#!/bin/bash
# Verify the self-destructing room's core on the host that runs OpenShell, Docker and a local model.
#  1. A forwarder exposes the local model server (loopback only) on the Docker bridge.
#  2. A sandbox with tmpfs working paths and ONE network rule is created: /opt/node/bin/node may
#     POST /v1/chat/completions (and GET /v1/models) on the local model. Nothing else.
#  3. From inside it: node reaches the local model; curl to the same endpoint (wrong program),
#     node to another model-server path, example.com and a hosted model API are all refused.
#  4. A host-side systemd timer, not this script and not a UI, deletes the sandbox after TTL seconds.
#  5. After deletion, a planted phrase is searched for in OpenShell's state, the gateway journal,
#     Docker's container logs, the model server's log, /dev/shm and /tmp. Counts and paths only.
# (OpenShell 0.1.12 to 0.1.14 ship no managed inference.local router, so the rule does that job.)
# The phrase lives only in a shell variable and inside the sandbox's tmpfs; it is never on a command line.
# Usage: bash room/self-destruct-verify.sh      (env: SN_TTL=150 SN_MODEL_PORT=8814)
set -u
TTL=${SN_TTL:-150}; MPORT=${SN_MODEL_PORT:-8814}
FWD_ADDR=172.17.0.1; FWD_PORT=18814; IMAGE=silent-night/room:1
TS=$(date -u +%Y%m%dT%H%M%SZ); NAME="sn-sd-$(date -u +%H%M%S)"; UNIT="sn-selfdestruct-$NAME"
OUT=/srv/openclaw-handoff/sd-verify; mkdir -p "$OUT" 2>/dev/null || OUT=$HOME; RES="$OUT/result-$TS.txt"
W=/dev/shm/sn-sdv-$TS; umask 077; mkdir -p "$W"
CANARY="SNSD$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
START=$(date +%s); pass=0; fail=0; FWD_PID=""; CREATE_PID=""
say(){ echo "$*" | tee -a "$RES"; }
ok(){ say "PASS  $*"; pass=$((pass+1)); }
bad(){ say "FAIL  $*"; fail=$((fail+1)); }
OS=$(command -v openshell) || { echo "STOP: openshell not on PATH"; exit 1; }
listed(){ "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n{f=1} END{exit !f}'; }
cleanup(){
  systemctl --user stop "$UNIT.timer" "$UNIT.service" >/dev/null 2>&1 || true
  listed && "$OS" sandbox delete "$NAME" >/dev/null 2>&1
  [ -n "$CREATE_PID" ] && kill "$CREATE_PID" 2>/dev/null
  [ -n "$FWD_PID" ] && kill "$FWD_PID" 2>/dev/null
  rm -rf "$W"; chmod 644 "$RES" 2>/dev/null
}
stop(){ say "STOP: $*"; cleanup; exit 1; }
trap 'stop "interrupted"' INT TERM
: >"$RES"; say "Silent Night self-destruct verification  $TS  host $(hostname)  sandbox $NAME  ttl ${TTL}s"
say "openshell $("$OS" --version 2>&1 | head -1)"

# preflight
docker info >/dev/null 2>&1 || stop "cannot reach Docker"
for i in 1 2 3 4 5; do "$OS" status 2>/dev/null | grep -q Connected && break; sleep 2; done
"$OS" status 2>/dev/null | grep -q Connected || stop "OpenShell gateway not connected"
[ -f /home/ameno/gpu-commissioning/gpu-job.json ] && [ "${SN_FORCE:-0}" != 1 ] && stop "gpu-job.json exists (a GPU booking may be active); rerun with SN_FORCE=1 if it is free"
curl -s -m 5 "http://127.0.0.1:$MPORT/health" | grep -q ok || stop "local model server not healthy on 127.0.0.1:$MPORT (not starting it)"
docker image inspect "$IMAGE" >/dev/null 2>&1 || stop "image $IMAGE missing (build it with room/up.sh once)"
ss -ltn "sport = :$FWD_PORT" | grep -q ":$FWD_PORT" && stop "port $FWD_PORT is already in use on the host"
sudo -n true 2>/dev/null || stop "passwordless sudo is needed to place the request inside the sandbox"

# 1. the local model on the Docker bridge (containers can't use host loopback)
cat >"$W/fwd.py" <<PYEOF
import asyncio
async def pipe(r,w):
    try:
        while (d:=await r.read(65536)): w.write(d); await w.drain()
    except Exception: pass
    finally: w.close()
async def h(r,w):
    try: tr,tw=await asyncio.open_connection("127.0.0.1",$MPORT)
    except Exception: w.close(); return
    await asyncio.gather(pipe(r,tw),pipe(tr,w))
async def main(): await (await asyncio.start_server(h,"$FWD_ADDR",$FWD_PORT)).serve_forever()
asyncio.run(main())
PYEOF
python3 -I "$W/fwd.py" >/dev/null 2>&1 & FWD_PID=$!; sleep 1
kill -0 "$FWD_PID" 2>/dev/null || stop "forwarder did not start on $FWD_ADDR:$FWD_PORT"
ok "local model reachable by sandboxes only through $FWD_ADDR:$FWD_PORT"

# 2. the room: one network rule, tmpfs working paths, no core dumps
cat >"$W/policy.yaml" <<YEOF
version: 1
filesystem_policy:
  include_workdir: false
  read_only: [/usr, /lib, /proc, /dev/urandom, /app, /etc, /var/log, /opt, /sandbox]
  read_write: [/room, /tmp, /dev/null]
landlock:
  compatibility: best_effort
process:
  run_as_user: sandbox
  run_as_group: sandbox
network_policies:
  local_model:
    name: local-model
    endpoints:
      - host: $FWD_ADDR
        port: $FWD_PORT
        protocol: rest
        enforcement: enforce
        allowed_ips: ["$FWD_ADDR/32"]
        rules:
          - allow: { method: GET, path: /v1/models }
          - allow: { method: POST, path: /v1/chat/completions }
    binaries:
      - { path: /opt/node/bin/node }
YEOF
setsid "$OS" sandbox create --name "$NAME" --from "$IMAGE" --policy "$W/policy.yaml" \
  --driver-config-json '{"docker":{"mounts":[{"type":"tmpfs","target":"/room","size_bytes":536870912,"mode":511},{"type":"tmpfs","target":"/tmp","size_bytes":268435456,"mode":1023}]}}' \
  --no-tty -- sh -c 'ulimit -c 0; exec sleep infinity' >"$W/create.log" 2>&1 & CREATE_PID=$!
for i in $(seq 1 90); do "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n && /Ready/{f=1} END{exit !f}' && break; sleep 1; done
"$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n && /Ready/{f=1} END{exit !f}' || stop "sandbox not Ready after 90 s: $(tail -3 "$W/create.log")"
CREATED=$(date +%s); ok "sandbox $NAME Ready: tmpfs /room and /tmp; one rule: node may POST /v1/chat/completions on the local model"

# 4 (armed now). host-side self-destruct, independent of this script and of any UI
systemd-run --user --unit "$UNIT" --on-active="${TTL}s" --timer-property=AccuracySec=1s "$OS" sandbox delete "$NAME" >>"$W/os.log" 2>&1 \
  && ok "self-destruct armed: systemd timer $UNIT deletes the sandbox at +${TTL}s" || stop "could not arm the timer: $(tail -2 "$W/os.log")"

# the request with the planted phrase goes into the sandbox's tmpfs, never onto a command line
C=$(docker ps --format '{{.Names}}' | grep "^openshell-default--$NAME-" | grep -v supervisor | head -1)
CPID=$(docker inspect -f '{{.State.Pid}}' "$C" 2>/dev/null)
[[ "$CPID" =~ ^[1-9][0-9]*$ ]] || stop "could not find the sandbox's host pid"
printf '{"model":"x","max_tokens":16,"messages":[{"role":"user","content":"Reference %s. Reply with the single word OK."}]}' "$CANARY" \
  | sudo -n tee "/proc/$CPID/root/tmp/req.json" >/dev/null && sudo -n chmod 644 "/proc/$CPID/root/tmp/req.json"

# 3. probes from inside the sandbox
X(){ timeout 330 "$OS" sandbox exec -n "$NAME" -- "$@" 2>&1; }
MURL="http://$FWD_ADDR:$FWD_PORT"
NODE_POST='const fs=require("fs");fetch(process.argv[1],{method:"POST",headers:{"content-type":"application/json"},body:fs.readFileSync("/tmp/req.json")}).then(async r=>{fs.writeFileSync("/tmp/resp.json",await r.text());console.log(r.status)}).catch(e=>console.log("ERR "+(e.cause&&e.cause.code||e.message)))'
NODE_GET='fetch(process.argv[1]).then(r=>console.log(r.status)).catch(e=>console.log("ERR "+(e.cause&&e.cause.code||e.message)))'
R=$(X env NODE_USE_ENV_PROXY=1 /opt/node/bin/node -e "$NODE_POST" "$MURL/v1/chat/completions" | tail -1)
BODY=$(X sh -c 'cat /tmp/resp.json 2>/dev/null' | head -c 4000)
MDL=$(printf '%s' "$BODY" | python3 -I -c 'import json,sys
try: d=json.load(sys.stdin); print(d.get("model","?"), "|", (d["choices"][0]["message"].get("content") or "")[:24].replace("\n"," "), "|", d.get("usage",{}).get("prompt_tokens","?"),"prompt tokens")
except Exception as e: print("unparsed:", str(e)[:60])')
[ "$R" = 200 ] && ok "node -> local model chat endpoint: HTTP 200 ($MDL)" || bad "node -> local model returned '$R' ($(printf '%s' "$BODY" | head -c 160 | tr '\n' ' '))"
refused(){ case "$2" in 2??|3??) bad "$1 reachable ($2)";; *) ok "$1 refused ($(printf '%s' "$2" | tail -1 | cut -c1-70))";; esac; }
refused "curl -> same chat endpoint (wrong program)" "$(X curl -sS -m 15 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data @/tmp/req.json "$MURL/v1/chat/completions" | tail -1)"
refused "node -> model server /slots (path not allowed)" "$(X env NODE_USE_ENV_PROXY=1 /opt/node/bin/node -e "$NODE_GET" "$MURL/slots" | tail -1)"
refused "node -> internet (example.com)" "$(X env NODE_USE_ENV_PROXY=1 /opt/node/bin/node -e "$NODE_GET" https://example.com/ | tail -1)"
refused "node -> hosted model API (api.openai.com)" "$(X env NODE_USE_ENV_PROXY=1 /opt/node/bin/node -e "$NODE_GET" https://api.openai.com/v1/models | tail -1)"
refused "curl -> internet (example.com)" "$(X curl -sS -m 15 -o /dev/null -w '%{http_code}' https://example.com/ | tail -1)"
DEN=$("$OS" logs "$NAME" -n 2000 --source sandbox 2>/dev/null | grep -a -c 'DENIED') || true
say "info  OpenShell sandbox log DENIED lines: ${DEN:-0}"

# 4. wait for the timer; this script never deletes the sandbox itself unless the timer fails
say "info  waiting for the self-destruct timer (no manual delete)..."
for i in $(seq 1 $((TTL+90))); do listed || break; sleep 1; done
GONE=$(date +%s)
if listed; then bad "sandbox still present $((GONE-CREATED))s after creation; timer did not fire"
else ok "sandbox destroyed by the host timer $((GONE-CREATED))s after creation (scheduled +${TTL}s)"; fi
sleep 3; LEFT=$(docker ps -a --format '{{.Names}}' | grep -c "^openshell-default--$NAME-") || true
[ "${LEFT:-0}" = 0 ] && ok "no containers left for $NAME" || bad "$LEFT container(s) left for $NAME"

# 5. where is the planted phrase now? counts and paths only
hits(){ grep -rlsF --binary-files=text "$CANARY" "$@" 2>/dev/null | grep -v "^$W"; }
: >"$W/paths"
for d in "$HOME/.config/openshell" "$HOME/.local/share/openshell" "$HOME/.local/state/openshell" /dev/shm /tmp; do
  [ -e "$d" ] || continue; n=$(hits "$d" | tee -a "$W/paths" | wc -l); say "info  phrase in $d: $n file(s)"; done
n=$(journalctl --user -u openshell-gateway --since "@$START" 2>/dev/null | grep -c -F "$CANARY"); say "info  phrase in gateway journal: $n line(s)"
n=$(sudo -n grep -rlsF --binary-files=text "$CANARY" /var/lib/docker/containers 2>/dev/null | wc -l); say "info  phrase in Docker container logs (all containers): $n file(s)"
n=$(docker logs --since "$START" glimmer 2>&1 | grep -c -F "$CANARY"); say "info  phrase in the model server's container log since start: $n line(s)"
[ -s "$W/paths" ] && say "info  paths: $(sort -u "$W/paths" | tr '\n' ' ')"

cleanup
say "RESULT: $pass passed, $fail failed in $(( $(date +%s)-START ))s.  Written to $RES"
[ "$fail" = 0 ]
