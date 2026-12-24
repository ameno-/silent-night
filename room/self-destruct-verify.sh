#!/bin/bash
# Verify the self-destructing room's core on the host that runs OpenShell, Docker and a local model.
#  1. OpenShell's privacy router (inference.local) is pointed at the local model server.
#  2. A sandbox with network_policies: {} and tmpfs working paths is created.
#  3. From inside it: inference.local answers (local model); example.com, a hosted model API and the
#     model server's own address are all refused.
#  4. A host-side systemd timer, not this script and not a UI, deletes the sandbox after TTL seconds.
#  5. After deletion, a planted phrase is searched for in OpenShell's state, the gateway journal,
#     Docker's container logs, the model server's log, /dev/shm and /tmp. Counts and paths only.
# The phrase lives only in a shell variable and inside the sandbox's tmpfs; it is never on a command line.
# Restores the gateway's previous inference setting and removes everything it created.
# Usage: bash room/self-destruct-verify.sh      (env: SN_TTL=150 SN_MODEL_PORT=8814 SN_MODEL=muse-glimmer-1.5-q4)
set -u
TTL=${SN_TTL:-150}; MPORT=${SN_MODEL_PORT:-8814}; MODEL=${SN_MODEL:-muse-glimmer-1.5-q4}
FWD_ADDR=172.17.0.1; FWD_PORT=18814; PROVIDER=sn-local-glimmer; IMAGE=silent-night/room:1
TS=$(date -u +%Y%m%dT%H%M%SZ); NAME="sn-sd-$(date -u +%H%M%S)"; UNIT="sn-selfdestruct-$NAME"
OUT=/srv/openclaw-handoff/sd-verify; mkdir -p "$OUT" 2>/dev/null || OUT=$HOME; RES="$OUT/result-$TS.txt"
W=/dev/shm/sn-sdv-$TS; umask 077; mkdir -p "$W"
CANARY="SNSD$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
START=$(date +%s); pass=0; fail=0
say(){ echo "$*" | tee -a "$RES"; }
ok(){ say "PASS  $*"; pass=$((pass+1)); }
bad(){ say "FAIL  $*"; fail=$((fail+1)); }
stop(){ say "STOP: $*"; cleanup; exit 1; }
OS=$(command -v openshell) || { echo "STOP: openshell not on PATH"; exit 1; }
PREV_PROVIDER=""; PREV_MODEL=""; FWD_PID=""; CREATE_PID=""
cleanup(){
  systemctl --user stop "$UNIT.timer" "$UNIT.service" >/dev/null 2>&1 || true
  "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n{f=1} END{exit !f}' && "$OS" sandbox delete "$NAME" >/dev/null 2>&1
  [ -n "$CREATE_PID" ] && kill "$CREATE_PID" 2>/dev/null
  if [ -n "$PREV_PROVIDER" ]; then "$OS" inference set --provider "$PREV_PROVIDER" --model "$PREV_MODEL" --no-verify >/dev/null 2>&1 && say "restored gateway inference: $PREV_PROVIDER / $PREV_MODEL"; fi
  "$OS" provider delete "$PROVIDER" >/dev/null 2>&1 || true
  [ -n "$FWD_PID" ] && kill "$FWD_PID" 2>/dev/null
  rm -rf "$W"; chmod 644 "$RES" 2>/dev/null
}
trap 'stop "interrupted"' INT TERM
: >"$RES"; say "Silent Night self-destruct verification  $TS  host $(hostname)  sandbox $NAME  ttl ${TTL}s"
say "openshell $("$OS" --version 2>&1 | head -1)"

# preflight
"$OS" inference --help >/dev/null 2>&1 || stop "this OpenShell has no 'inference' command (privacy router unavailable in this version)"
docker info >/dev/null 2>&1 || stop "cannot reach Docker"
for i in 1 2 3 4 5; do "$OS" status 2>/dev/null | grep -q Connected && break; sleep 2; done
"$OS" status 2>/dev/null | grep -q Connected || stop "OpenShell gateway not connected"
[ -f /home/ameno/gpu-commissioning/gpu-job.json ] && [ "${SN_FORCE:-0}" != 1 ] && stop "gpu-job.json exists (a GPU booking may be active); rerun with SN_FORCE=1 if it is free"
curl -s -m 5 "http://127.0.0.1:$MPORT/health" | grep -q ok || stop "local model server not healthy on 127.0.0.1:$MPORT (not starting it)"
docker image inspect "$IMAGE" >/dev/null 2>&1 || stop "image $IMAGE missing (build it with room/up.sh once)"
OTHERS=$("$OS" sandbox list --names 2>/dev/null | awk 'NF{print $1}' | grep -vix name | tr '\n' ' ')
[ -z "$OTHERS" ] || stop "other sandboxes are running ($OTHERS); inference set is gateway-wide, so this test waits until none are"
PREV=$("$OS" inference get 2>/dev/null || true)
PREV_PROVIDER=$(printf '%s\n' "$PREV" | sed -n 's/^ *Provider: *//p' | head -1); PREV_MODEL=$(printf '%s\n' "$PREV" | sed -n 's/^ *Model: *//p' | head -1)
say "previous gateway inference: ${PREV_PROVIDER:-none} / ${PREV_MODEL:-none}"

# 1. route inference.local to the local model (containers can't use host loopback, so forward from docker0)
cat >"$W/fwd.py" <<EOF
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
EOF
python3 -I "$W/fwd.py" >/dev/null 2>&1 & FWD_PID=$!; sleep 1
kill -0 "$FWD_PID" 2>/dev/null || stop "forwarder did not start on $FWD_ADDR:$FWD_PORT"
"$OS" provider delete "$PROVIDER" >/dev/null 2>&1 || true
"$OS" provider create --name "$PROVIDER" --type openai --credential OPENAI_API_KEY=unused \
  --config "OPENAI_BASE_URL=http://$FWD_ADDR:$FWD_PORT/v1" >>"$W/os.log" 2>&1 || stop "provider create failed: $(tail -2 "$W/os.log")"
"$OS" inference set --provider "$PROVIDER" --model "$MODEL" --timeout 300 >>"$W/os.log" 2>&1 || stop "inference set failed: $(tail -2 "$W/os.log")"
ok "inference.local routed to the local model ($("$OS" inference get 2>/dev/null | tr -s ' \n' ' '))"

# 2. the room: no network rules, tmpfs working paths, no core dumps
cat >"$W/policy.yaml" <<'EOF'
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
network_policies: {}
EOF
setsid "$OS" sandbox create --name "$NAME" --from "$IMAGE" --policy "$W/policy.yaml" \
  --driver-config-json '{"docker":{"mounts":[{"type":"tmpfs","target":"/room","size_bytes":536870912,"mode":511},{"type":"tmpfs","target":"/tmp","size_bytes":268435456,"mode":1023}]}}' \
  --no-tty -- sh -c 'ulimit -c 0; exec sleep infinity' >"$W/create.log" 2>&1 & CREATE_PID=$!
for i in $(seq 1 90); do "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n && /Ready/{f=1} END{exit !f}' && break; sleep 1; done
"$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n && /Ready/{f=1} END{exit !f}' || stop "sandbox not Ready after 90 s: $(tail -3 "$W/create.log")"
CREATED=$(date +%s); ok "sandbox $NAME Ready with network_policies: {} and tmpfs /room, /tmp"

# 4 (armed now). host-side self-destruct, independent of this script and of any UI
systemd-run --user --unit "$UNIT" --on-active="${TTL}s" --timer-property=AccuracySec=1s "$OS" sandbox delete "$NAME" >>"$W/os.log" 2>&1 \
  && ok "self-destruct armed: systemd timer $UNIT deletes the sandbox at +${TTL}s" || stop "could not arm the timer: $(tail -2 "$W/os.log")"

# put the request (with the planted phrase) into the sandbox's tmpfs without a command line
C=$(docker ps --format '{{.Names}}' | grep "^openshell-default--$NAME-" | grep -v supervisor | head -1)
CPID=$(docker inspect -f '{{.State.Pid}}' "$C" 2>/dev/null)
[[ "$CPID" =~ ^[1-9][0-9]*$ ]] && sudo -n true 2>/dev/null || stop "need the sandbox's host pid and passwordless sudo to place the request"
printf '{"model":"x","max_tokens":16,"messages":[{"role":"user","content":"Reference %s. Reply with the single word OK."}]}' "$CANARY" \
  | sudo -n tee "/proc/$CPID/root/tmp/req.json" >/dev/null && sudo -n chmod 644 "/proc/$CPID/root/tmp/req.json"

# 3. probes from inside the sandbox
X(){ timeout 330 "$OS" sandbox exec -n "$NAME" -- "$@" 2>&1; }
R=$(X curl -sS -m 300 -o /tmp/resp.json -w '%{http_code}' -H 'Content-Type: application/json' --data @/tmp/req.json https://inference.local/v1/chat/completions)
BODY=$(X sh -c 'cat /tmp/resp.json 2>/dev/null' | head -c 4000)
MDL=$(printf '%s' "$BODY" | python3 -I -c 'import json,sys
try: d=json.load(sys.stdin); print(d.get("model","?"), "|", (d["choices"][0]["message"].get("content") or "")[:24].replace("\n"," "), "|", d.get("usage",{}).get("prompt_tokens","?"),"prompt tokens")
except Exception as e: print("unparsed:", str(e)[:60])')
[ "$R" = 200 ] && ok "inference.local -> local model: HTTP 200 ($MDL)" || bad "inference.local returned '$R' ($(printf '%s' "$BODY" | head -c 160 | tr '\n' ' '))"
probe(){ local label=$1 url=$2 c; c=$(X curl -sS -m 15 -o /dev/null -w '%{http_code}' "$url"); case "$c" in 2??|3??) bad "$label reachable (HTTP $c)";; *) ok "$label refused ($(printf '%s' "$c" | tail -1 | cut -c1-80))";; esac; }
probe "internet (example.com)" https://example.com/
probe "hosted model API (api.openai.com)" https://api.openai.com/v1/models
probe "model server directly ($FWD_ADDR:$FWD_PORT)" "http://$FWD_ADDR:$FWD_PORT/v1/models"
probe "model server via host.openshell.internal:$MPORT" "http://host.openshell.internal:$MPORT/v1/models"
DEN=$("$OS" logs "$NAME" -n 2000 --source sandbox 2>/dev/null | grep -a -c 'DENIED') || true
say "info  OpenShell sandbox log DENIED lines: ${DEN:-0}"

# 4. wait for the timer; this script never deletes the sandbox itself unless the timer fails
say "info  waiting for the self-destruct timer (no manual delete)..."
for i in $(seq 1 $((TTL+90))); do "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n{f=1} END{exit !f}' || break; sleep 1; done
GONE=$(date +%s)
if "$OS" sandbox list 2>/dev/null | awk -v n="$NAME" '$1==n{f=1} END{exit !f}'; then bad "sandbox still present $((GONE-CREATED))s after creation; timer did not fire"
else ok "sandbox destroyed by the timer $((GONE-CREATED))s after creation (scheduled +${TTL}s)"; fi
sleep 3; LEFT=$(docker ps -a --format '{{.Names}}' | grep -c "^openshell-default--$NAME-") || true
[ "${LEFT:-0}" = 0 ] && ok "no containers left for $NAME" || bad "$LEFT container(s) left for $NAME"

# 5. where is the planted phrase now? counts and paths only
hits(){ grep -rlsF --binary-files=text "$CANARY" "$@" 2>/dev/null | grep -v "^$W" ; }
for d in "$HOME/.config/openshell" "$HOME/.local/share/openshell" "$HOME/.local/state/openshell" /dev/shm /tmp; do
  [ -e "$d" ] || continue; n=$(hits "$d" | tee -a "$W/paths" | wc -l); say "info  phrase in $d: $n file(s)"; done
n=$(journalctl --user -u openshell-gateway --since "@$START" 2>/dev/null | grep -c -F "$CANARY"); say "info  phrase in gateway journal: $n line(s)"
n=$(sudo -n grep -rlsF --binary-files=text "$CANARY" /var/lib/docker/containers 2>/dev/null | wc -l); say "info  phrase in Docker container logs (all containers): $n file(s)"
n=$(docker logs --since "$START" glimmer 2>&1 | grep -c -F "$CANARY"); say "info  phrase in the model server's container log since start: $n line(s)"
[ -s "$W/paths" ] && say "info  paths: $(sort -u "$W/paths" | tr '\n' ' ')"

cleanup
say "RESULT: $pass passed, $fail failed in $(( $(date +%s)-START ))s.  Written to $RES"
[ "$fail" = 0 ]
