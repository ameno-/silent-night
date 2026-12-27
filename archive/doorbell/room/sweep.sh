#!/bin/bash
# Does anything of a room session survive on the host's disk after the room is closed?
# Usage: room/sweep.sh [--control] [--full] [--room NAME] [--out FILE]
#   (default)  memory room. Plants canaries, searches the places a trace could land while the room is up and again after closing it.
#              Exit 0 = no canary anywhere, exit 1 = at least one hit, exit 2 = the sweep itself failed.
#   --control  disk-backed room (up.sh --disk). The sweep must FIND the canary while the room is up. Exit 0 = found, 1 = blind.
#   --full     adds a raw scan of the whole root volume (hours; runs at idle I/O priority).
# Canaries (random, kept in RAM, never printed), all delivered the way real use does, nothing by `openshell sandbox exec`:
#   doc (inside a file in the read-only documents folder, which the agent is asked to read),
#   ui (typed into the Control UI; incognito in memory mode; the control uses a normal session so the room saves the chat and there is something to find), cmd (an argument of a command the agent runs),
#   url / agenturl (URL paths of requests the agent makes, denied: plain http and https).
# --control adds execarg: a canary passed by `openshell sandbox exec` as an argument. That is the one way content
#   reaches the gateway's command preview; with gateway log_level "info" the journal keeps it (expected hit), with
#   "warn" (this machine) it does not, and the control checks that instead.
# The room is a throwaway named by --room (default "sweeproom"), never silent-room.
# What each mode supports (printed at the end):
#   quick:        while the room is up, no canary is in any file on disk (the locations listed)
#   --control:    the same search finds canaries in a disk-backed room; with --full the raw scan finds the leftovers
#                 of a closed disk room in freed blocks
#   --full:       after closing, the whole root volume holds no canary; only valid next to a --control --full that found some
set -uo pipefail
MODE=memory; FULL=0; OUT=""; NAME=sweeproom
while [ $# -gt 0 ]; do case "$1" in
  --control) MODE=disk;; --full) FULL=1;; --room) NAME=$2; shift;; --out) OUT=$2; shift;;
  *) echo "unknown option $1" >&2; exit 2;; esac; shift; done
[ "$NAME" != silent-room ] || { echo "refusing to use silent-room" >&2; exit 2; }
export SILENT_NIGHT_ROOM=$NAME SILENT_NIGHT_UI_PORT=${SILENT_NIGHT_UI_PORT:-18791}
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
REPO=$(cd "$ROOM_DIR/.." && pwd); EVID=$(cd "$REPO/../evidence" && pwd)
STAMP=$(date +%Y%m%d-%H%M%S); [ -n "$OUT" ] || OUT=$EVID/sweep-$MODE$([ $FULL = 1 ] && echo -full)-$STAMP.txt
exec > >(tee "$OUT") 2>&1
echo "sweep: $MODE room '$NAME' $([ $FULL = 1 ] && echo full || echo quick) $(date -Is)"

room_exists && { echo "room '$NAME' already exists; close it first (room/down.sh with SILENT_NIGHT_ROOM=$NAME)" >&2; exit 2; }
C=$(mktemp -d /dev/shm/sweep-canary-XXXXXX); chmod 700 "$C"; mkdir "$C/docs" "$C/raw"
cleanup(){ room_exists && "$ROOM_DIR/down.sh" >/dev/null 2>&1; rm -rf "$C"; }
trap cleanup EXIT
LABELS="doc ui cmd url agenturl"; [ "$MODE" = disk ] && LABELS="$LABELS execarg"
# A canary is SN + a run tag (8 hex) + one letter for its route + 16 hex. The searches below look for that prefix and shape,
# so the scanning step never holds a full canary value; the values live in $C/raw only until they are delivered.
declare -A CODE=([doc]=d [ui]=u [cmd]=m [url]=r [agenturl]=a [execarg]=x)
TAG=$(openssl rand -hex 4); RX="SN${TAG}[dumrax][0-9a-f]{16}"
for l in $LABELS; do echo "SN${TAG}${CODE[$l]}$(openssl rand -hex 8)" >"$C/raw/$l"; done
V(){ cat "$C/raw/$1"; }

# the owner's documents plus one file that carries the doc canary
cp -r "$REPO/demo/hollis"/. "$C/docs/"; printf 'Reference number: %s\n' "$(V doc)" >"$C/docs/canary.txt"

export NODE_PATH=${NODE_PATH:-$HOME/dev/openclaw-challenge/tools/pw/node_modules}
export CHROME=${CHROME:-$HOME/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell}
export LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-$HOME/.cache/pwlibs/usr/lib/x86_64-linux-gnu} ROOM_STATE=$STATE UI_PORT
UPARGS=(); [ "$MODE" = disk ] && UPARGS=(--disk); export SILENT_NIGHT_ALLOW_INFO=1   # the control may run the room at gateway info; up.sh refuses that for real use
"$ROOM_DIR/up.sh" "${UPARGS[@]}" "$C/docs" >/dev/null || { echo "up.sh failed" >&2; exit 2; }
rm -rf "$C/docs"   # the room has its copy
echo "room up ($MODE mode)"

# 1. typed question in an incognito session; the agent reads the doc and runs the commands itself. The end word is spelled
# out in pieces so it shows on the page only once the agent has answered. Nothing is delivered from the host by exec.
{ echo "Reference $(V ui). Please read /sandbox/docs/canary.txt and tell me what it says."
  echo "Then run these three commands, one after the other, and tell me briefly what happened:"
  echo "1. curl -s -m 5 https://example.com/ref/$(V agenturl)"
  echo "2. curl -s -m 5 http://example.com/ref/$(V url)"
  echo "3. echo $(V cmd)"
  echo "End your reply with the single word made of ZEBRA, then Q, then 7, written together."; } >"$C/prompt.txt"
# own session, so the driver and its browser can be ended by group before the scan
R=$(DOC=$(V doc) SENTINEL_MIN=1 WAIT_LOOPS=150 setsid bash -c 'echo $$ >"$1"; shift; exec node "$@"' _ "$C/drvpid" "$ROOM_DIR/ui-ask.cjs" "$C/prompt.txt" ZEBRAQ7 $([ "$MODE" = memory ] && echo --incognito) ${SWEEP_SHOT:+--shot "$SWEEP_SHOT"} 2>/dev/null) && echo "agent turn: reply received ($R)" || echo "agent turn: no reply ($R)"
DP=$(cat "$C/drvpid" 2>/dev/null); LEFT=$(pgrep -g "$DP" 2>/dev/null | wc -l); [ -z "$DP" ] || kill -KILL -- "-$DP" 2>/dev/null
echo "chat driver and browser ended before the scan (processes still alive in its group: $LEFT)"
sleep 2
DENIED=$(openshell logs "$NAME" -n 20000 --source sandbox 2>/dev/null | grep -a -c 'DENIED /usr/bin/curl') || true
echo "denied curl connections made by the agent: $DENIED (the url and agenturl canaries were in those requests)"
# The agent may decline to send a token-like string to an outside host (the room's own rule); that is its choice,
# and nothing is then sent from the host in its place. The result says which canaries were exercised.
case "$R" in *doc-text-on-page*) EXER="doc ui cmd";; *) EXER="ui cmd";; esac
echo "$R" | grep -q "^reply-received" || { echo "the agent did not answer; the canaries were not exercised" >&2; exit 2; }
[ "$DENIED" -ge 2 ] && EXER="$EXER url agenturl" || echo "NOTE: the agent made $DENIED of the 2 denied requests, so the url and agenturl canaries were not (fully) exercised"
echo "canaries exercised through the agent: $EXER"
if [ "$MODE" = disk ]; then  # control 3: content passed by exec reaches the gateway's command preview
  openshell sandbox exec -n "$NAME" -- echo "$(V execarg)" >/dev/null 2>&1; sleep 3
  GWLEVEL=$(sed -n 's/^log_level *= *"\(.*\)"/\1/p' ~/.config/openshell/gateway.toml | head -1); GWLEVEL=${GWLEVEL:-info}
  echo "exec-argument control: gateway log_level is $GWLEVEL"
fi

# one hit counter for every place: matches go to awk, which prints a label and a number, never the match
tally(){ awk 'BEGIN{n=split("d doc u ui m cmd r url a agenturl x execarg",a," "); for(i=1;i<n;i+=2)lab[a[i]]=a[i+1]} {c[lab[substr($0,11,1)]]++} END{for(k in c)print k,c[k]}'; }
TOTAL=0; LOCS=0
report(){ # $1 location label; stdin: "label count" lines
  local line="" n=0 l c; declare -A got=()
  while read -r l c; do [ -n "$l" ] && got[$l]=$c; done
  for l in $LABELS; do c=${got[$l]:-0}; line="$line $l=$c"; n=$((n+c)); done
  printf '%-34s %6d  (%s )\n' "$1" "$n" "${line# }"; TOTAL=$((TOTAL+n)); [ "$n" -gt 0 ] && LOCS=$((LOCS+1)); return 0
}
G(){ nice -n 10 ionice -c3 sudo grep -rahoE "$RX" "$@" 2>/dev/null | tally; }

H=$HOME
scan_all(){
  report "docker data (/var/lib/docker)" < <(G /var/lib/docker)
  report "docker container logs" < <(G /var/lib/docker/containers)
  report "openshell state and config" < <(G $H/.local/state/openshell $H/.config/openshell $H/.local/share/openshell)
  report "openclaw state (host)" < <(G $H/.openclaw $H/.local/state/openclaw)
  report "/tmp and /var/tmp" < <(G /tmp /var/tmp)
  report "/var/log/syslog (+.1)" < <(G /var/log/syslog /var/log/syslog.1)
  report "/var/log/auth.log (+.1)" < <(G /var/log/auth.log /var/log/auth.log.1)
  report "/var/log rotated .gz" < <(sudo sh -c 'zcat /var/log/*.gz /var/log/*/*.gz 2>/dev/null' | nice -n 10 grep -aoE "$RX" | tally)
  report "/var/log (all files)" < <(G /var/log)
  report "evidence and repo" < <(G $H/dev/openclaw-challenge/evidence $H/dev/openclaw-challenge/silent-night)
  report "journal (system and user)" < <({ sudo journalctl -a --no-pager -o cat 2>/dev/null; journalctl --user -a --no-pager -o cat 2>/dev/null; } | nice -n 10 grep -aoE "$RX" | tally)
  report "gateway audit file (RAM)" < <(G /dev/shm/openshell-audit)
}
rm -rf "$C/raw" "$C/prompt.txt"   # no full canary value stays on this side
echo "-- while the room is up: location, hits (label=count)"
scan_all; LIVE=$TOTAL; TOTAL=0; LOCS=0
EXECJ=""; if [ "$MODE" = disk ]; then
  EXECJ=$({ sudo journalctl -a --no-pager -o cat 2>/dev/null; journalctl --user -a --no-pager -o cat 2>/dev/null; } | grep -aoE "SN${TAG}x[0-9a-f]{16}" | wc -l)
  case "$GWLEVEL" in
    info|debug|trace) [ "${EXECJ:-0}" -gt 0 ] && echo "exec-argument control OK: the journal holds the exec argument ($EXECJ lines); expected, and the reason normal use never passes content by exec" || echo "exec-argument control FAILED: log_level is $GWLEVEL but the journal has no preview" ;;
    *) echo "exec-argument control: log_level is $GWLEVEL, so the preview is kept out of the journal on purpose: journal lines with the exec argument = ${EXECJ:-0} (expected 0). The positive control needs log_level info." ;;
  esac
fi
for c in $(docker ps --format '{{.Names}}' | grep "^openshell-default--$NAME-" | grep -v supervisor); do  # what the session cost under the limit
  d=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' "$c").scope
  echo "room memory: peak $(( $(cat $d/memory.peak) / 1048576 )) MB, now $(( $(cat $d/memory.current) / 1048576 )) MB, limit $(( $(cat $d/memory.max) / 1048576 )) MB, tmpfs (shmem) $(( $(awk '/^shmem /{print $2}' $d/memory.stat) / 1048576 )) MB, swap limit $(cat $d/memory.swap.max), swap used $(cat $d/memory.swap.current), oom kills $(awk '/^oom_kill /{print $2}' $d/memory.events)"
done
"$ROOM_DIR/down.sh" >/dev/null || { echo "down.sh failed" >&2; exit 2; }
echo "room closed"; sleep 2
echo "-- after closing: location, hits (label=count)"
scan_all; AFTER=$TOTAL; TOTAL=$((LIVE+AFTER))

if [ "$FULL" = 1 ]; then
  DEV=$(findmnt -no SOURCE /); echo "-- raw scan of $DEV (idle I/O priority); started $(date -Is)"
  RAW=$(sudo ionice -c3 nice -n19 python3 -I "$ROOM_DIR/rawscan.py" "$DEV" "$TAG" | tr -cd '[:print:]\n')
  echo "$RAW" | grep -E '^(scanned bytes|total hits)' ; n=$(echo "$RAW" | sed -n 's/^total hits: \([0-9]*\).*/\1/p')
  # where each raw hit lies: in an unallocated block (a leftover of a deleted file), in swap.img (RAM that was swapped out),
  # or inside a live file (path shown, never content)
  BL=$(echo "$RAW" | awk '/^[0-9]+ /{print int($1/4096)}' | sort -un | tr '\n' ' ')
  if [ -n "$BL" ]; then
    echo "$RAW" | grep -E '^[0-9]+ ' >"$C/rawhits"
    sudo debugfs -R "icheck $BL" "$DEV" 2>/dev/null | awk -F'\t' 'NR>1{print $1, $2}' >"$C/blk2ino"
    for ino in $(awk '$2 ~ /^[0-9]+$/{print $2}' "$C/blk2ino" | sort -un); do echo "$ino $(sudo debugfs -R "ncheck $ino" "$DEV" 2>/dev/null | awk -F'\t' 'NR>1{print $2}' | head -1)"; done >"$C/ino2path"
    echo "raw hits by place (offset, canary label, place):"
    while read -r off lab _; do b=$((off/4096)); i=$(awk -v b=$b '$1==b{print $2}' "$C/blk2ino")
      if [ -z "$i" ] || [ "$i" = "<block" ]; then pl="unallocated block"; else pl="file $(awk -v i=$i '$1==i{print $2}' "$C/ino2path")"; fi
      echo "$lab $pl"; done <"$C/rawhits" | sort | uniq -c | sed 's/^/  /'
    UNALLOC=$(while read -r off lab _; do b=$((off/4096)); i=$(awk -v b=$b '$1==b{print $2}' "$C/blk2ino"); { [ -z "$i" ] || [ "$i" = "<block" ]; } && echo x; done <"$C/rawhits" | wc -l)
    SWAPN=$(while read -r off lab _; do b=$((off/4096)); i=$(awk -v b=$b '$1==b{print $2}' "$C/blk2ino"); [ -n "$i" ] && awk -v i=$i '$1==i && $2 ~ /swap\.img$/{f=1} END{exit !f}' "$C/ino2path" && echo x; done <"$C/rawhits" | wc -l)
    echo "raw hits in unallocated blocks: $UNALLOC of $n; in swap.img (RAM swapped out): $SWAPN"
  fi
  RAWN=${n:-0}; RAWFREE=${UNALLOC:-0}; RAWSWAP=${SWAPN:-0}; n=$((RAWN-RAWSWAP)); TOTAL=$((TOTAL+RAWN-RAWSWAP)); echo "raw scan finished $(date -Is)"
fi
echo "not covered: RAM (swap is only seen by --full), other disks, other machines, the model server's own memory"
echo "total hits: $TOTAL (while up $LIVE, after closing $AFTER); canaries exercised through the agent: $EXER"
if [ "$MODE" = disk ]; then
  echo "hits while up: $LIVE, after closing: $AFTER (deleting the room removes its disk layer; only the raw scan can see what is left in freed blocks)"
  OK=1
  [ "$LIVE" -gt 0 ] || { echo "CONTROL FAILED: the sweep found nothing in a disk-backed room, so it cannot be trusted"; OK=0; }
  case "$GWLEVEL" in info|debug|trace) [ "${EXECJ:-0}" -gt 0 ] || OK=0;; esac
  if [ "$FULL" = 1 ]; then [ "${RAWFREE:-0}" -gt 0 ] || { echo "CONTROL FAILED: the raw scan found no canary in unallocated blocks after closing a disk room (hits in swap.img do not count)"; OK=0; }; fi
  echo "this run supports: the file search finds canaries in a disk room while it is up ($LIVE hits)$([ "$FULL" = 1 ] && echo "; the raw scan finds leftovers of the closed disk room in unallocated blocks (${RAWFREE:-0} of ${RAWN:-0} raw hits; the rest are swap or live files), so a raw scan of 0 after a memory room means something")"
  echo "this run does not support: any claim about a memory room"
  [ "$OK" = 1 ] && { echo "CONTROL OK"; exit 0; }; echo "CONTROL FAILED"; exit 1
fi
if [ "$FULL" = 1 ]; then
  echo "this run supports: while up, no canary in any file of the listed locations ($LIVE hits); after closing, no canary in unallocated blocks of the root volume ($RAWFREE of ${RAWN:-0} raw hits are in freed blocks; the rest are swap or live files), scan $(date -Is)"
  echo "valid only together with a --control --full run that found hits in the same volume"
else
  echo "this run supports: while the room is up, no canary is in any file of the listed locations ($LIVE hits)"
  echo "this run does not support: anything after the room is closed (leftovers in freed blocks need --full); 'after closing $AFTER' above is files only"
fi
if [ "$TOTAL" -eq 0 ] && [ "${RAWSWAP:-0}" -gt 0 ]; then
  echo "RESULT: no canary in any file or unallocated block, but swap.img holds ${RAWSWAP} canary hits. Swap is host RAM that was paged out; the sweep's own processes (shell, browser driver, tmpfs files) hold the canaries too, so the hits cannot be attributed to the room."
  exit 3
fi
[ "$TOTAL" -eq 0 ] && { echo "PASS: no canary on disk"; exit 0; }
echo "FAIL: a canary reached the disk"; exit 1
