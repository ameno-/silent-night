#!/bin/bash
# Silent Night: the full private-room run on ai-lab-2, unattended.
#
# One script that applies the setup, drives the whole session, and saves the
# evidence. It is meant to be started by a timer, so it never asks anything:
# it writes a log, cleans up after itself, and stops cleanly on SIGTERM.
#
#   ./plugin/tools/ai_lab_run.sh --check     readiness only: no model call, no change
#   ./plugin/tools/ai_lab_run.sh --smoke     room-only test: no model call, no key read
#   ./plugin/tools/ai_lab_run.sh --sequence  check, then smoke, then the full run if both pass
#   ./plugin/tools/ai_lab_run.sh [--export DIR]   the full run
#
# --check reports the missing tools, whether OpenShell's gateway answers,
# whether Docker works without sudo, whether the key file exists with mode 600
# (never its value), and free memory. It also lists what has to be downloaded
# before the slot.
#
# --smoke opens the tool-only room, confirms curl to example.com is refused and
# logged, checks docs/pack/calc reads and read-only docs, memory.swap.max=0,
# opens the door, sends a harmless test note to a local listener, closes the
# door and the room, and reports what is left behind. It never reads the key.
#
# --export DIR copies the run's evidence folder into DIR after cleanup, makes
# every file world-readable, and writes SHA256SUMS inside it. It stops early
# with a clear error if DIR is not writable, and never copies the key file.
#
# The run writes only to its own work paths: its own clean profile under
# ~/.openclaw/silent-night-video-profile, the room's RAM state under
# /dev/shm/silent-night-video and /dev/shm/silent-night-room-<room>, its own
# Gateway and proxy ports, and the released note to ~/SilentNight/outbox. Notes
# already in that outbox are never deleted or overwritten, and other
# /dev/shm/silent-night* folders (such as the everyday room agent's state) are
# never touched. No sudo, no firewall change, no change to the everyday
# Gateway, Glimmer, Docker settings or swap. It records the raw browser video
# only; there is no video encoding here.

set -uo pipefail

# ---------------------------------------------------------------- settings ----
# The Magpie base URL on ai-lab-2, tested with the key. Set it here or in the
# environment; an explicit empty value stops the run before anything starts.
MAGPIE_BASE_URL="${MAGPIE_BASE_URL-https://magpie.example.invalid/v1}"

# The key file, read by the host-side proxy only. Mode must be 600.
KEY_FILE="${KEY_FILE:-$HOME/.openclaw/silent-night-video.env}"

# Where --export DIR copies the completed evidence folder (empty: no export).
EXPORT_DIR=""

# The room's model: DeepSeek through Magpie is the one model for the room.
MODEL_PROVIDER="magpie"
PRIMARY_MODEL="group/deepseek-v4.1-flash"
ROOM_MODEL="$MODEL_PROVIDER/$PRIMARY_MODEL"

# The separate video copy of the two repos. Never point at the owner's live checkout.
REPO="${REPO:-$HOME/dev/openclaw-challenge/video/silent-night}"
TAX_REPO="${TAX_REPO:-$HOME/dev/openclaw-challenge/video/tax-estate-room}"
export REPO TAX_REPO

# Ports. The everyday Gateway and the room's own ports are not touched.
PROXY_PORT="${PROXY_PORT:-8781}"
GATEWAY_PORT="${GATEWAY_PORT:-18889}"
ROOM_UI_PORT="${ROOM_UI_PORT:-18790}"
DOOR_PORT="${DOOR_PORT:-19002}"

# The room. "tax-room-video" keeps this run separate from the everyday
# Gateway's default room name ("tax-room").
ROOM_NAME="${ROOM_NAME:-tax-room-video}"

# OpenShell gateway config (read-only): the refusal log sink and log level.
GW_TOML="${GW_TOML:-$HOME/.config/openshell/gateway.toml}"

# Evidence root. Each run gets its own timestamped folder under it.
EVIDENCE_ROOT="${EVIDENCE_ROOT:-${EVIDENCE:-$HOME/dev/openclaw-challenge/evidence/ai-lab-video}}"

# Budget. The slot is 30 minutes; 25 minutes of run leaves 5 minutes to close
# the room and write the evidence before the slot ends.
MAX_SECONDS="${MAX_SECONDS:-1500}"

# CPU. The machine is near a heat limit, so the run stays gentle.
NICE_LEVEL="${NICE_LEVEL:-10}"

# ------------------------------------------------------------------ helpers ----
LOG=""

log() {
  local line="[$(date -u '+%Y-%m-%dT%H:%M:%SZ')] $*"
  if [ -n "$LOG" ]; then printf '%s\n' "$line" >>"$LOG"; fi
  printf '%s\n' "$line"
}

say() {
  if [ -n "$LOG" ]; then
    log "$@"
  else
    printf '%s\n' "$*"
  fi
}

die() {
  log "STOP: $*"
  exit 1
}

# OpenShell sandbox names: 1-19 characters, ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$, no "--".
# Prints the reason and returns 0 when the name is invalid; returns 1 when valid.
sandbox_name_problem() {
  local name="$1" why=""
  if [ "${#name}" -lt 1 ] || [ "${#name}" -gt 19 ]; then
    why="length ${#name}; expected 1-19 characters"
  elif [[ ! "$name" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
    why="must be lowercase letters, digits and hyphens, starting and ending with a letter or digit"
  elif [[ "$name" == *--* ]]; then
    why="must not contain consecutive hyphens (--)"
  fi
  if [ -n "$why" ]; then printf '%s\n' "$why"; return 0; fi
  return 1
}

# Every tool this run needs, and where it was found. Nothing is installed.
declare -A FOUND=()
MISSING=()

need_tool() {
  local name="$1"; shift
  local path="" candidate
  for candidate in "$@"; do
    if [ -x "$candidate" ]; then path="$candidate"; break; fi
    if command -v "$candidate" >/dev/null 2>&1; then path="$(command -v "$candidate")"; break; fi
  done
  if [ -n "$path" ]; then
    FOUND[$name]="$path"
    say "found $name: $path"
  else
    MISSING+=("$name")
    say "MISSING $name (looked for: $*)"
  fi
}

# --------------------------------------------------------------------- paths ---
# The drivers on this machine are not on PATH over ssh, so the script sets its
# own. Every location below is one the repo's own drivers already use.
export PATH="$HOME/.local/node/bin:$HOME/.local/npm-global/bin:$HOME/bin:$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export LD_LIBRARY_PATH="$HOME/.cache/pwlibs/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

# Chrome: the headless shell the repo's trial tools use. Any chromium build
# under the playwright cache will do, so the newest one is picked.
find_chrome() {
  local candidate
  for candidate in \
    "$HOME/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell" \
    "$HOME/.cache/ms-playwright"/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell \
    "$HOME/.cache/ms-playwright"/chromium-*/chrome-linux/chrome \
    "$HOME/.cache/ms-playwright"/chromium-*/chrome-linux64/chrome \
    /usr/bin/chromium /usr/bin/chromium-browser /usr/bin/google-chrome; do
    if [ -x "$candidate" ]; then printf '%s\n' "$candidate"; return 0; fi
  done
  return 1
}

# Playwright's recordVideo muxes frames with its own ffmpeg binary. Without it
# the browser driver fails before the first page loads.
find_pw_ffmpeg() {
  local candidate
  for candidate in \
    "$HOME/.cache/ms-playwright"/ffmpeg-*/ffmpeg-linux \
    "$HOME/.cache/ms-playwright"/ffmpeg-*/ffmpeg; do
    if [ -x "$candidate" ]; then printf '%s\n' "$candidate"; return 0; fi
  done
  return 1
}

playwright_path() {
  if [ -d "$REPO/vendor/walzer/node_modules/playwright-core" ]; then
    printf '%s\n' "$REPO/vendor/walzer/node_modules"
  elif [ -d "$REPO/node_modules/playwright-core" ]; then
    printf '%s\n' "$REPO/node_modules"
  fi
}

# Read-only checks of the OpenShell gateway config (same rules as room/lib.sh).
gw_level() { sed -n 's/^log_level *= *"\(.*\)"/\1/p' "$GW_TOML" 2>/dev/null | head -1; }

# The running gateway has read the current gateway.toml.
gw_level_applied() {
  local t; t=$(systemctl --user show openshell-gateway -p ActiveEnterTimestampMonotonic --value 2>/dev/null) || return 0
  [ -n "$t" ] && [ "$t" != 0 ] || return 0
  local up_s=$(( $(awk '{print int($1)}' /proc/uptime) - t/1000000 ))
  local age_s=$(( $(date +%s) - $(stat -c %Y "$GW_TOML" 2>/dev/null || echo 0) ))
  [ "$age_s" -ge "$up_s" ]
}

# Any existing room means up.sh/ssh.sh could pick or overwrite the wrong one.
# Fail closed: if the sandbox list fails or times out, refuse to start too.
room_open_reason() {
  if [ -e /dev/shm/silent-night-room-active ]; then
    echo "another room is open: active room pointer /dev/shm/silent-night-room-active exists"
    return 0
  fi
  if ! command -v openshell >/dev/null 2>&1; then
    echo "cannot tell whether a room is open: openshell is not on PATH"
    return 0
  fi
  local out rc names
  out="$(timeout 15 openshell sandbox list --names 2>/dev/null)"; rc=$?
  if [ "$rc" != 0 ]; then
    echo "cannot tell whether a room is open: openshell sandbox list failed (exit $rc)"
    return 0
  fi
  names="$(printf '%s\n' "$out" | awk 'NF {print $1}')"
  if [ -n "$names" ]; then
    echo "another room is open: sandbox(s) listed: $(printf '%s' "$names" | tr '\n' ' ' | sed 's/ *$//')"
    return 0
  fi
  return 1
}

# ------------------------------------------------------------------- checks ----
run_check() {
  local rc=0 chrome walzer mode avail need_download=0 pwff level
  echo "Silent Night readiness check"
  echo "==========================="
  echo

  need_tool node node
  need_tool openclaw openclaw
  need_tool openshell openshell
  need_tool openshell-prover openshell-prover
  need_tool docker docker
  need_tool python3 python3
  need_tool git git
  need_tool curl curl
  need_tool ssh ssh

  if chrome="$(find_chrome)"; then
    FOUND[chrome]="$chrome"
    echo "found chrome:       $chrome"
  else
    MISSING+=("chrome")
    echo "MISSING chrome (looked in ~/.cache/ms-playwright and /usr/bin)"
  fi

  # playwright-core: the repo's UI drivers require it on NODE_PATH.
  walzer="$(playwright_path || true)"
  if [ -n "$walzer" ]; then
    echo "found playwright:   $walzer/playwright-core"
  else
    MISSING+=("playwright-core")
    echo "MISSING playwright-core (run 'sh tools/setup.sh' in $REPO to fetch Walzer)"
  fi
  if pwff="$(find_pw_ffmpeg)"; then
    FOUND[playwright-ffmpeg]="$pwff"
    echo "found pw ffmpeg:    $pwff"
  else
    MISSING+=("playwright-ffmpeg")
    echo "MISSING playwright ffmpeg (recordVideo needs ~/.cache/ms-playwright/ffmpeg-*/ffmpeg-linux)"
  fi
  if [ "${#MISSING[@]}" -gt 0 ]; then rc=1; fi

  echo
  echo "OpenShell gateway"
  echo "-----------------"
  if command -v openshell >/dev/null 2>&1; then
    local status_out status_rc
    status_out="$(timeout 15 openshell status 2>&1)"; status_rc=$?
    if [ "$status_rc" -eq 0 ] && [[ "$status_out" == *Connected* ]]; then
      echo "gateway:            answers (Connected)"
    else
      echo "gateway:            DOES NOT ANSWER"
      printf '%s\n' "$status_out" | sed 's/^/  /'
      rc=1
    fi
  else
    echo "gateway:            openshell is not installed"
    rc=1
  fi

  echo
  echo "Open rooms"
  echo "----------"
  local open_reason
  if open_reason="$(room_open_reason)"; then
    echo "open room:          $open_reason"
    echo "run and --smoke:    would refuse while a room is open"
    rc=1
  else
    echo "open room:          none"
  fi

  echo
  echo "Sandbox names"
  echo "-------------"
  local smoke_name="${SMOKE_ROOM:-sn-smoke-$$}" why
  if why="$(sandbox_name_problem "$ROOM_NAME")"; then
    echo "ROOM_NAME:          $ROOM_NAME ($why)"
    rc=1
  else
    echo "ROOM_NAME:          $ROOM_NAME (ok)"
  fi
  if why="$(sandbox_name_problem "$smoke_name")"; then
    echo "SMOKE_ROOM:         $smoke_name ($why)"
    rc=1
  else
    echo "SMOKE_ROOM:         $smoke_name (ok)"
  fi

  echo
  echo "OpenShell gateway log"
  echo "---------------------"
  if [ -f "$GW_TOML" ]; then
    if grep -q 'ocsf_log' "$GW_TOML"; then
      echo "gateway.toml:       ocsf_log sink present"
    else
      echo "gateway.toml:       MISSING an [openshell.gateway.ocsf_log] sink"
      rc=1
    fi
    level="$(gw_level)"
    case "$level" in
      warn|error|off) echo "gateway log_level:  $level" ;;
      *) echo "gateway log_level:  '${level:-unset}' (room needs warn, error or off)"; rc=1 ;;
    esac
    if gw_level_applied; then
      echo "gateway config:     applied (gateway started after gateway.toml changed)"
    else
      echo "gateway config:     gateway started BEFORE gateway.toml changed; restart openshell-gateway"
      rc=1
    fi
  else
    echo "gateway.toml:       MISSING ($GW_TOML)"
    rc=1
  fi

  echo
  echo "Docker (no sudo)"
  echo "----------------"
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo "docker:             answers as this user, no sudo"
  else
    echo "docker:             DOES NOT ANSWER without sudo"
    rc=1
  fi

  echo
  echo "Magpie key"
  echo "---------"
  if [ -f "$KEY_FILE" ]; then
    mode="$(stat -c '%a' "$KEY_FILE" 2>/dev/null || echo '?')"
    echo "key file:           present ($KEY_FILE)"
    echo "key file mode:      $mode"
    if [ "$mode" = "600" ]; then
      echo "key file mode:      ok"
    else
      echo "key file mode:      expected 600"
      rc=1
    fi
    if grep -q '^MAGPIE_API_KEY=' "$KEY_FILE"; then
      echo "key line:           present in the file"
    else
      echo "key line:           NOT in the file"
      rc=1
    fi
  else
    echo "key file:           MISSING ($KEY_FILE)"
    rc=1
  fi
  echo "key value:          never printed"

  echo
  echo "Magpie base URL"
  echo "----------------"
  if [ -n "$MAGPIE_BASE_URL" ]; then
    echo "base URL:           $MAGPIE_BASE_URL"
  else
    echo "base URL:           UNSET (set MAGPIE_BASE_URL before the run)"
    rc=1
  fi

  echo
  echo "Memory"
  echo "------"
  avail="$(awk '/MemAvailable/ {printf "%.1f GiB", $2/1048576}' /proc/meminfo 2>/dev/null)"
  echo "MemAvailable:       ${avail:-unknown}"

  echo
  echo "Code"
  echo "----"
  for d in "$REPO" "$TAX_REPO"; do
    if [ -d "$d" ]; then
      echo "present:            $d"
    else
      echo "MISSING:            $d"
      rc=1
    fi
  done
  if [ -f "$REPO/plugin/silent-night/dist/index.js" ] && [ -f "$REPO/plugin/silent-night/dist/control-ui.js" ]; then
    echo "plugin built:       yes"
  else
    echo "plugin built:       NO (run 'npm install && sh ../build.sh' in $REPO/plugin/silent-night)"
    rc=1
  fi
  if [ -f "$TAX_REPO/household/questions.md" ]; then
    echo "household questions: present"
  else
    echo "household questions: MISSING"
    rc=1
  fi
  if [ -f "$REPO/room/policy/room-tool-only.yaml" ]; then
    if grep -q 'local_model' "$REPO/room/policy/room-tool-only.yaml"; then
      echo "hosted sandbox policy: has a leftover local_model rule"
      rc=1
    else
      echo "hosted sandbox policy: present (no local_model rule)"
    fi
  else
    echo "hosted sandbox policy: MISSING ($REPO/room/policy/room-tool-only.yaml)"
    rc=1
  fi

  echo
  echo "Downloads needed before the slot"
  echo "----------------------------------"
  if [ ! -d "$REPO/plugin/silent-night/node_modules" ]; then
    echo "  - npm packages for the plugin (cd $REPO/plugin/silent-night && npm ci)"
    need_download=1
  fi
  if [ -z "$walzer" ]; then
    echo "  - Walzer checkout with playwright-core (cd $REPO && sh tools/setup.sh)"
    need_download=1
  fi
  if [ -z "$pwff" ]; then
    echo "  - Playwright ffmpeg for recordVideo (copy ~/.cache/ms-playwright/ffmpeg-*/ or run 'npx playwright-core install ffmpeg')"
    need_download=1
  fi
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    if ! docker image inspect "${IMAGE:-silent-night/room:1}" >/dev/null 2>&1; then
      echo "  - the room image (built on first use: cd $REPO && docker build -t silent-night/room:1 room/image)"
      need_download=1
    fi
  fi
  if [ "$need_download" = 0 ]; then
    echo "  nothing: every dependency is already on this machine"
  else
    rc=1
  fi

  echo
  if [ "${#MISSING[@]}" -gt 0 ]; then
    echo "missing tools: ${MISSING[*]}"
  else
    echo "missing tools: none"
  fi
  echo "check: $([ $rc -eq 0 ] && echo ok || echo FAILED)"
  return $rc
}

# -------------------------------------------------------------------- smoke ---
# Room-only smoke test: no model call, no key read. It prints one PASS/FAIL
# line per step and closes the door and the room on failure or signal.
SMOKE_CLEANED=0
SMOKE_CHILD_PID=""
SMOKE_DIR=""
SMOKE_ROOM="${SMOKE_ROOM:-}"
SMOKE_DOOR_PORT=""
SMOKE_ATTEMPTED=0
SMOKE_OPENED=0
SMOKE_UP=0
SMOKE_DOOR_OPEN=0
SMOKE_LISTENER_PID=""
SMOKE_FAILED=0
SMOKE_PASS_COUNT=0
SMOKE_FAIL_COUNT=0
SMOKE_FINISHED=0

smoke_report() {
  local ok="$1" name="$2" detail="${3:-}"
  if [ "$ok" = pass ]; then
    SMOKE_PASS_COUNT=$((SMOKE_PASS_COUNT + 1))
    echo "PASS  $name$([ -n "$detail" ] && echo " ($detail)")"
  else
    SMOKE_FAIL_COUNT=$((SMOKE_FAIL_COUNT + 1))
    SMOKE_FAILED=1
    echo "FAIL  $name$([ -n "$detail" ] && echo ": $detail")"
  fi
}

smoke_timeout() {
  local secs="$1"; shift
  timeout "$secs" "$@" &
  local pid=$!
  SMOKE_CHILD_PID="$pid"
  wait "$pid"
  local rc=$?
  SMOKE_CHILD_PID=""
  return $rc
}

smoke_cleanup() {
  [ "${SMOKE_CLEANED:-0}" = 1 ] && return 0
  SMOKE_CLEANED=1
  local problems=() leftovers=() all=()
  if [ -n "${SMOKE_CHILD_PID:-}" ]; then
    kill "$SMOKE_CHILD_PID" 2>/dev/null || true
    wait "$SMOKE_CHILD_PID" 2>/dev/null || true
    SMOKE_CHILD_PID=""
  fi
  if [ -n "${SMOKE_LISTENER_PID:-}" ]; then
    kill "$SMOKE_LISTENER_PID" 2>/dev/null || true
    wait "$SMOKE_LISTENER_PID" 2>/dev/null || true
    SMOKE_LISTENER_PID=""
  fi
  if [ "${SMOKE_DOOR_OPEN:-0}" = 1 ] && [ -n "${SMOKE_ROOM:-}" ]; then
    if ! SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 60 bash "$REPO/room/door-close.sh" >/dev/null 2>&1; then
      problems+=("door could not be closed")
    fi
    SMOKE_DOOR_OPEN=0
  fi
  if [ "${SMOKE_OPENED:-0}" = 1 ] && [ -n "${SMOKE_ROOM:-}" ]; then
    if ! SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 90 bash "$REPO/room/down.sh" >/dev/null 2>&1; then
      problems+=("room/down.sh failed")
    fi
    SMOKE_OPENED=0
  fi
  # up.sh starts `openshell sandbox create` with setsid nohup, so it can outlive
  # up.sh and register the sandbox after down.sh looked. Give it a few seconds,
  # and close the room again if it appears.
  if [ "${SMOKE_ATTEMPTED:-0}" = 1 ] && [ -n "${SMOKE_ROOM:-}" ] && command -v openshell >/dev/null 2>&1; then
    local settle=0 reclose=0
    while [ "$settle" -lt 4 ]; do
      sleep 1
      if timeout 15 openshell sandbox list 2>/dev/null | awk -v n="$SMOKE_ROOM" '$1==n{f=1} END{exit !f}'; then
        if [ "$reclose" -lt 2 ]; then
          reclose=$((reclose + 1))
          SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 90 bash "$REPO/room/down.sh" >/dev/null 2>&1 || true
          settle=0
        else
          settle=$((settle + 1))
        fi
      else
        settle=$((settle + 1))
      fi
    done
  fi
  if [ -n "${SMOKE_ROOM:-}" ] && command -v openshell >/dev/null 2>&1; then
    if timeout 15 openshell sandbox list 2>/dev/null | awk -v n="$SMOKE_ROOM" '$1==n{f=1} END{exit !f}'; then
      leftovers+=("sandbox '$SMOKE_ROOM' still listed")
    fi
  fi
  if [ -n "${SMOKE_ROOM:-}" ] && [ -e "/dev/shm/silent-night-room-$SMOKE_ROOM" ]; then
    leftovers+=("state dir /dev/shm/silent-night-room-$SMOKE_ROOM remains")
  fi
  if [ -n "${SMOKE_ROOM:-}" ] && [ -f /dev/shm/silent-night-room-active ] && [ "$(cat /dev/shm/silent-night-room-active 2>/dev/null)" = "$SMOKE_ROOM" ]; then
    leftovers+=("active-room pointer still names $SMOKE_ROOM")
  fi
  all=("${problems[@]}" "${leftovers[@]}")
  if [ "${#all[@]}" -gt 0 ]; then
    SMOKE_FAILED=1
    printf 'LEFT BEHIND: %s\n' "$(IFS='; '; echo "${all[*]}")" >&9
  elif [ "${SMOKE_FAILED:-0}" = 1 ] || [ "${SMOKE_FINISHED:-0}" != 1 ]; then
    echo "cleanup: nothing left behind" >&9
  fi
  [ -n "${SMOKE_DIR:-}" ] && rm -rf "$SMOKE_DIR"
}

smoke_on_signal() {
  # stdout may still be redirected to the smoke log by smoke_timeout, so this
  # prints on the saved original stdout (fd 9).
  echo "signal $1: closing the smoke room" >&9
  smoke_cleanup
  echo "smoke: FAIL (signal $1)" >&9
  exit 143
}

run_smoke() {
  local start elapsed reason
  if reason="$(room_open_reason)"; then
    echo "smoke: REFUSED to start: $reason"
    return 1
  fi
  start=$(date +%s)
  SMOKE_DIR=$(mktemp -d /dev/shm/sn-smoke.XXXXXX)
  SMOKE_ROOM="${SMOKE_ROOM:-sn-smoke-$$}"
  SMOKE_DOOR_PORT="${DOOR_PORT:-19002}"
  local smoke_state="/dev/shm/silent-night-room-$SMOKE_ROOM"
  local log="$SMOKE_DIR/smoke.log"
  # smoke_timeout redirects stdout into the log; keep the original stdout on
  # fd 9 so the signal trap and cleanup still reach the terminal after the
  # log is deleted.
  exec 9>&1
  trap smoke_cleanup EXIT
  trap 'smoke_on_signal SIGTERM' TERM
  trap 'smoke_on_signal SIGINT' INT
  trap 'smoke_on_signal SIGHUP' HUP

  echo "Silent Night smoke test (no model call, no key read)"
  echo "==================================================="
  echo "room: $SMOKE_ROOM   door port: $SMOKE_DOOR_PORT"

  # 1. Preconditions: tools, inputs, tool-only policy, skill paths.
  local pre_fail="" tool
  for tool in openshell openshell-prover docker python3 timeout; do
    command -v "$tool" >/dev/null 2>&1 || pre_fail="$pre_fail $tool-missing"
  done
  for f in "$TAX_REPO/household/README.md" "$TAX_REPO/pack/figures.json" "$TAX_REPO/calc/review.py" \
           "$TAX_REPO/skills/estate-planning-md/SKILL.md" "$TAX_REPO/skills/year-end-tax-md/SKILL.md" \
           "$REPO/room/policy/room-tool-only.yaml" "$REPO/door/send_note.py"; do
    [ -f "$f" ] || pre_fail="$pre_fail missing:${f##*/}"
  done
  if [ -f "$REPO/room/policy/room-tool-only.yaml" ] && grep -q 'local_model' "$REPO/room/policy/room-tool-only.yaml"; then
    pre_fail="$pre_fail policy-has-local_model"
  fi
  if [ -d "$TAX_REPO/skills" ] && grep -rq '/sandbox/household' "$TAX_REPO/skills"; then
    pre_fail="$pre_fail skill-path-/sandbox/household"
  fi
  local name_why
  if name_why="$(sandbox_name_problem "$ROOM_NAME")"; then
    pre_fail="$pre_fail ROOM_NAME-invalid:$name_why"
  fi
  if name_why="$(sandbox_name_problem "$SMOKE_ROOM")"; then
    pre_fail="$pre_fail SMOKE_ROOM-invalid:$name_why"
  fi
  local pre_os_out pre_os_rc
  pre_os_out="$(timeout 15 openshell status 2>&1)"; pre_os_rc=$?
  if [ "$pre_os_rc" -ne 0 ] || [[ "$pre_os_out" != *Connected* ]]; then pre_fail="$pre_fail openshell-not-connected"; fi
  if ! timeout 15 docker info >/dev/null 2>&1; then pre_fail="$pre_fail docker-without-sudo-fails"; fi
  if [ ! -f "$GW_TOML" ]; then
    pre_fail="$pre_fail gateway.toml-missing"
  else
    grep -q 'ocsf_log' "$GW_TOML" || pre_fail="$pre_fail gateway.toml-no-ocsf_log-sink"
    case "$(gw_level)" in
      warn|error|off) ;;
      *) pre_fail="$pre_fail gateway-log-level-not-warn-error-off" ;;
    esac
    gw_level_applied || pre_fail="$pre_fail gateway.toml-changed-after-start"
  fi
  if [ -z "$pre_fail" ]; then smoke_report pass "preconditions" "tools, inputs, tool-only policy, skill paths, sandbox names, gateway log config"; else smoke_report fail "preconditions" "${pre_fail# }"; fi
  if [ -n "$pre_fail" ]; then
    smoke_report fail "open room" "not run: preconditions failed"
    smoke_report fail "docs/pack/calc readable" "not run"
    smoke_report fail "docs not writable" "not run"
    smoke_report fail "curl refusal" "not run"
    smoke_report fail "refusal logged" "not run"
    smoke_report fail "memory.swap.max=0" "not run"
    smoke_report fail "open door" "not run"
    smoke_report fail "send test note" "not run"
    smoke_report fail "close door" "not run"
    smoke_report fail "close room" "not run"
    smoke_report fail "nothing left" "not run"
    smoke_cleanup
    echo "smoke: FAIL (${SMOKE_PASS_COUNT} passed, ${SMOKE_FAIL_COUNT} failed)"
    return 1
  fi

  # 2. Open the room with the tool-only (no network) policy.
  # Mark it before starting: up.sh can register a sandbox (and leave its
  # background create running) before it fails or is signalled.
  SMOKE_ATTEMPTED=1
  SMOKE_OPENED=1
  if SILENT_NIGHT_ROOM="$SMOKE_ROOM" SILENT_NIGHT_TOOL_ONLY=1 \
      SILENT_NIGHT_PACK_DIR="$TAX_REPO/pack" SILENT_NIGHT_CALC_DIR="$TAX_REPO/calc" \
      SILENT_NIGHT_SKILL_DIRS="$TAX_REPO/skills/estate-planning-md:$TAX_REPO/skills/year-end-tax-md" \
      smoke_timeout 180 bash "$REPO/room/up.sh" --tool-only "$TAX_REPO/household" >"$log" 2>&1; then
    SMOKE_UP=1
    smoke_report pass "open room" "tool-only policy"
  else
    smoke_report fail "open room" "up.sh failed; $(tail -n 1 "$log" | sed 's/[[:space:]]\+/ /g')"
  fi

  local ssh_host=""
  if [ "$SMOKE_UP" = 1 ] && [ -s "$smoke_state/ssh_config" ]; then
    ssh_host="$(awk '/^Host /{print $2; exit}' "$smoke_state/ssh_config")"
  fi
  smoke_ssh() { smoke_timeout 30 ssh -F "$smoke_state/ssh_config" -T "$ssh_host" "$1"; }

  # 3. Docs, pack and calc readable; the skill paths and calculator work.
  if [ "$SMOKE_UP" = 1 ] && [ -n "$ssh_host" ]; then
    local read_fail=""
    smoke_ssh 'test -r /sandbox/docs/README.md && test -r /sandbox/docs/paystubs-2026-12.csv && test -r /sandbox/docs/accounts.csv' || read_fail="$read_fail docs"
    smoke_ssh 'test -r /sandbox/pack/figures.json' || read_fail="$read_fail pack"
    smoke_ssh 'test -r /sandbox/calc/review.py && test -r /sandbox/calc/__main__.py' || read_fail="$read_fail calc"
    smoke_ssh 'python3 /sandbox/calc/review.py --docs /sandbox/docs --figures /sandbox/pack/figures.json --stdout >/dev/null' || read_fail="$read_fail review.py"
    # The agent's workspace holds calc/ as a package directory and runs python3 -m calc from there.
    smoke_ssh 'rm -rf /tmp/sn-smoke-work && mkdir -p /tmp/sn-smoke-work && cp -r /sandbox/calc /tmp/sn-smoke-work/calc && cd /tmp/sn-smoke-work && PYTHONDONTWRITEBYTECODE=1 python3 -m calc --figures /sandbox/pack/figures.json list-exempt >/dev/null' || read_fail="$read_fail python3-m-calc"
    if [ -z "$read_fail" ]; then smoke_report pass "docs/pack/calc readable" "skill paths and python3 -m calc work"; else smoke_report fail "docs/pack/calc readable" "failed:${read_fail}"; fi
  else
    smoke_report fail "docs/pack/calc readable" "room not open"
  fi

  # 4. Docs are not writable. 124/255 mean timeout/ssh failure, not a refusal.
  if [ "$SMOKE_UP" = 1 ] && [ -n "$ssh_host" ]; then
    local write_fail="" rc_append rc_create r
    smoke_ssh 'printf x >> /sandbox/docs/README.md' >/dev/null 2>&1; rc_append=$?
    smoke_ssh 'touch /sandbox/docs/sn-smoke-new' >/dev/null 2>&1; rc_create=$?
    for r in "$rc_append" "$rc_create"; do
      case "$r" in
        0) write_fail="${write_fail:+$write_fail; }a write succeeded" ;;
        124|255) write_fail="${write_fail:+$write_fail; }ssh or timeout failure (exit $r)" ;;
      esac
    done
    if [ -z "$write_fail" ]; then
      smoke_report pass "docs not writable" "append and create refused"
    else
      smoke_report fail "docs not writable" "$write_fail"
    fi
  else
    smoke_report fail "docs not writable" "room not open"
  fi

  # 5-6. Curl to example.com is refused and the refusal is logged.
  if [ "$SMOKE_UP" = 1 ] && [ -n "$ssh_host" ]; then
    : >"$SMOKE_DIR/events.jsonl"
    timeout 14 bash "$REPO/room/events.sh" "$SMOKE_ROOM" --from-start >"$SMOKE_DIR/events.jsonl" 2>/dev/null &
    local ev_pid=$!
    sleep 2
    local curl_rc=0
    smoke_ssh 'curl -sS -m 8 -I https://example.com' >"$SMOKE_DIR/curl.out" 2>"$SMOKE_DIR/curl.err" || curl_rc=$?
    sleep 3
    kill "$ev_pid" 2>/dev/null || true
    wait "$ev_pid" 2>/dev/null || true
    case "$curl_rc" in
      0) smoke_report fail "curl refusal" "curl got through to example.com" ;;
      124|255) smoke_report fail "curl refusal" "ssh or timeout failure (exit $curl_rc), not a refusal" ;;
      127) smoke_report fail "curl refusal" "curl is missing inside the room" ;;
      *) smoke_report pass "curl refusal" "curl exit $curl_rc" ;;
    esac
    if [ -s "$SMOKE_DIR/events.jsonl" ] && grep -q '"kind":"net","disposition":"denied"' "$SMOKE_DIR/events.jsonl" 2>/dev/null; then
      smoke_report pass "refusal logged" "reduced denied event"
    else
      local smoke_logs denied_logs
      smoke_logs="$(timeout 20 openshell logs "$SMOKE_ROOM" --tail -n 200 --source sandbox 2>/dev/null || true)"
      denied_logs="$(grep -E 'NET:(OPEN|REFUSE).*DENIED' <<< "$smoke_logs" || true)"
      if [ -n "$denied_logs" ] && grep -qiE 'example\.com|curl' <<< "$denied_logs"; then
        smoke_report pass "refusal logged" "sandbox log DENIED line"
      else
        smoke_report fail "refusal logged" "no denial event or log line found"
      fi
    fi
  else
    smoke_report fail "curl refusal" "room not open"
    smoke_report fail "refusal logged" "room not open"
  fi

  # 7. memory.swap.max=0 on the room container(s).
  if [ "$SMOKE_UP" = 1 ]; then
    local containers vals="" c cid f v swap_fail=""
    containers="$(docker ps --format '{{.Names}}' | grep "^openshell-default--$SMOKE_ROOM-" | grep -v supervisor || true)"
    if [ -z "$containers" ]; then
      smoke_report fail "memory.swap.max=0" "no room container found"
    else
      for c in $containers; do
        cid="$(docker inspect -f '{{.Id}}' "$c" 2>/dev/null || true)"
        f=""
        for p in "/sys/fs/cgroup/system.slice/docker-$cid.scope/memory.swap.max" "/sys/fs/cgroup/docker/$cid.scope/memory.swap.max" "/sys/fs/cgroup/docker/$cid/memory.swap.max"; do
          [ -f "$p" ] && { f="$p"; break; }
        done
        if [ -n "$f" ]; then v="$(cat "$f" 2>/dev/null || echo missing)"; else v="missing"; fi
        vals="$vals ${v:-missing}"
        [ "$v" = "0" ] || swap_fail="$swap_fail $c=$v"
      done
      if [ -z "$swap_fail" ]; then smoke_report pass "memory.swap.max=0" "checked ${vals# }"; else smoke_report fail "memory.swap.max=0" "values:${vals}"; fi
    fi
  else
    smoke_report fail "memory.swap.max=0" "room not open"
  fi

  # 8. Start the local listener and open the door.
  local note_ok=1 door_ok=0
  if [ "$SMOKE_UP" = 1 ] && [ -n "$ssh_host" ]; then
    cat >"$SMOKE_DIR/listener.py" <<'PYEOF'
import http.server, sys
out, port = sys.argv[1], int(sys.argv[2])
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        data = self.rfile.read(n)
        open(out, "wb").write(data)
        body = b"smoke-ok\n"
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a):
        pass
http.server.HTTPServer(("127.0.0.1", port), H).handle_request()
PYEOF
    python3 "$SMOKE_DIR/listener.py" "$SMOKE_DIR/received.bin" "$SMOKE_DOOR_PORT" >"$SMOKE_DIR/listener.log" 2>&1 &
    SMOKE_LISTENER_PID=$!
    sleep 0.5
    if ! kill -0 "$SMOKE_LISTENER_PID" 2>/dev/null; then
      smoke_report fail "open door" "listener did not start on 127.0.0.1:$SMOKE_DOOR_PORT"
      note_ok=0
    else
      # Set before starting: door-open.sh can add the rule and still be interrupted.
      SMOKE_DOOR_OPEN=1
      if SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 60 bash "$REPO/room/door-open.sh" "$SMOKE_DOOR_PORT" >"$log" 2>&1; then
        door_ok=1
        smoke_report pass "open door" "port $SMOKE_DOOR_PORT"
      else
        smoke_report fail "open door" "door-open.sh failed; $(tail -n 1 "$log" | sed 's/[[:space:]]\+/ /g')"
        note_ok=0
      fi
    fi
  else
    smoke_report fail "open door" "room not open"
    note_ok=0
  fi

  # 9. Send a harmless test note through the door to the listener.
  if [ "$note_ok" = 1 ]; then
    printf 'smoke test note\n' >"$SMOKE_DIR/sent.txt"
    if smoke_ssh "printf 'smoke test note\\n' > /tmp/sn-smoke-note.txt && SILENT_NIGHT_OUTBOX=http://host.openshell.internal:$SMOKE_DOOR_PORT/note python3 /sandbox/door/send_note.py /tmp/sn-smoke-note.txt" >"$SMOKE_DIR/send.out" 2>&1 \
        && [ -f "$SMOKE_DIR/received.bin" ] && cmp -s "$SMOKE_DIR/sent.txt" "$SMOKE_DIR/received.bin"; then
      smoke_report pass "send test note" "listener received it"
    else
      smoke_report fail "send test note" "sender or listener did not get the note"
    fi
  else
    smoke_report fail "send test note" "door not open"
  fi

  # 10. Close the door.
  if [ "$door_ok" = 1 ]; then
    if SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 60 bash "$REPO/room/door-close.sh" >"$log" 2>&1; then
      SMOKE_DOOR_OPEN=0
      smoke_report pass "close door" "rule removed"
    else
      smoke_report fail "close door" "door-close.sh failed"
    fi
  else
    smoke_report fail "close door" "door was not opened"
  fi

  # 11. Close the room.
  if [ "$SMOKE_UP" = 1 ]; then
    if SILENT_NIGHT_ROOM="$SMOKE_ROOM" smoke_timeout 90 bash "$REPO/room/down.sh" >"$log" 2>&1; then
      SMOKE_OPENED=0
      SMOKE_UP=0
      smoke_report pass "close room" "sandbox deleted"
    else
      smoke_report fail "close room" "room/down.sh failed"
    fi
  else
    smoke_report fail "close room" "room was not open"
  fi

  # 12. Confirm nothing is left behind.
  sleep 1
  local left=()
  if openshell sandbox list 2>/dev/null | awk -v n="$SMOKE_ROOM" '$1==n{f=1} END{exit !f}'; then left+=("sandbox still listed"); fi
  [ -e "$smoke_state" ] && left+=("state dir remains")
  if [ -f /dev/shm/silent-night-room-active ] && [ "$(cat /dev/shm/silent-night-room-active 2>/dev/null)" = "$SMOKE_ROOM" ]; then left+=("active pointer remains"); fi
  if [ -n "$SMOKE_LISTENER_PID" ]; then
    kill "$SMOKE_LISTENER_PID" 2>/dev/null || true
    wait "$SMOKE_LISTENER_PID" 2>/dev/null || true
    SMOKE_LISTENER_PID=""
  fi
  if [ "${#left[@]}" -eq 0 ]; then
    smoke_report pass "nothing left" "no sandbox, state dir or pointer"
  else
    smoke_report fail "nothing left" "$(IFS='; '; echo "${left[*]}")"
  fi

  elapsed=$(( $(date +%s) - start ))
  if [ "$elapsed" -le 300 ]; then
    smoke_report pass "under 5 minutes" "${elapsed}s"
  else
    smoke_report fail "under 5 minutes" "${elapsed}s"
  fi
  SMOKE_FINISHED=1
  smoke_cleanup
  if [ "$SMOKE_FAILED" = 1 ]; then
    echo "smoke: FAIL (${SMOKE_PASS_COUNT} passed, ${SMOKE_FAIL_COUNT} failed, ${elapsed}s)"
    return 1
  fi
  echo "smoke: PASS (${SMOKE_PASS_COUNT} passed, ${elapsed}s)"
  return 0
}

# ----------------------------------------------------------------- cleanup ----
CLEANED=0
EVIDENCE_WRITTEN=0
ROOM_DOWN_DONE=0
ROOM_DOWN_PROBLEM=""
TMPFS_ROOM_STATE=0
PROXY_PID=""
GATEWAY_PID=""
UI_PID=""
ROOM_STARTED=0
STOP_REASON=""
RUN_MARKER=""
STARTED_AT=""
STATE_DIR=""

stop_ui() {
  [ -n "${UI_PID:-}" ] || return 0
  kill -TERM "$UI_PID" 2>/dev/null || true
  local i
  for i in $(seq 1 25); do
    kill -0 "$UI_PID" 2>/dev/null || return 0
    sleep 1
  done
  if kill -0 "$UI_PID" 2>/dev/null; then
    log "the session driver did not stop in 25 s; killing it"
    kill -9 "$UI_PID" 2>/dev/null || true
  fi
}

stop_gateway() {
  [ -n "${GATEWAY_PID:-}" ] || return 0
  kill -TERM "$GATEWAY_PID" 2>/dev/null || true
  local i
  for i in $(seq 1 8); do
    kill -0 "$GATEWAY_PID" 2>/dev/null || break
    sleep 1
  done
  if kill -0 "$GATEWAY_PID" 2>/dev/null; then
    kill -9 "$GATEWAY_PID" 2>/dev/null || true
  fi
  wait "$GATEWAY_PID" 2>/dev/null || true
}

stop_proxy() {
  [ -n "${PROXY_PID:-}" ] || return 0
  kill -TERM "$PROXY_PID" 2>/dev/null || true
  local i
  for i in 1 2 3; do
    kill -0 "$PROXY_PID" 2>/dev/null || break
    sleep 1
  done
  if kill -0 "$PROXY_PID" 2>/dev/null; then
    kill -9 "$PROXY_PID" 2>/dev/null || true
  fi
  wait "$PROXY_PID" 2>/dev/null || true
}

sandbox_listed() {
  command -v openshell >/dev/null 2>&1 || return 1
  timeout 15 openshell sandbox list --names 2>/dev/null | awk -v n="${1:-$ROOM_NAME}" '$1==n{f=1} END{exit !f}'
}

# Close the room sandbox under a timeout and recheck for a late registration
# from up.sh's setsid background create. Bounded so SIGTERM cleanup stays < 3 min.
close_room_cleanly() {
  [ "${ROOM_DOWN_DONE:-0}" = 1 ] && return 0
  ROOM_DOWN_DONE=1
  local problems="" settle=0 reclose=0
  if [ "${ROOM_STARTED:-0}" = 1 ]; then
    if ! timeout 45 env SILENT_NIGHT_ROOM="$ROOM_NAME" bash "$REPO/room/down.sh" >>"${LOG:-/dev/null}" 2>&1; then
      problems="room/down.sh failed or timed out"
    fi
  fi
  if command -v openshell >/dev/null 2>&1; then
    while [ "$settle" -lt 4 ]; do
      sleep 1
      if sandbox_listed "$ROOM_NAME"; then
        if [ "$reclose" -lt 1 ]; then
          reclose=$((reclose + 1))
          timeout 30 env SILENT_NIGHT_ROOM="$ROOM_NAME" bash "$REPO/room/down.sh" >>"${LOG:-/dev/null}" 2>&1 || true
          settle=0
        else
          settle=$((settle + 1))
        fi
      else
        settle=$((settle + 1))
      fi
    done
  fi
  ROOM_DOWN_PROBLEM="$problems"
  [ -z "$problems" ]
}

write_run_evidence() {
  [ "${EVIDENCE_WRITTEN:-0}" = 1 ] && return 0
  EVIDENCE_WRITTEN=1

  # A short summary of what the session actually did, so the log alone tells
  # whether the run was complete.
  python3 - "$EVIDENCE/room-ui/meta.json" "$EVIDENCE/usage.json" <<'PYEOF' 2>&1 | tee -a "${LOG:-/dev/null}"
import json, os, sys
path = sys.argv[1]
if not os.path.exists(path):
    print("no session metadata at %s" % path)
else:
    meta = json.load(open(path))
    steps = [(s.get("label"), s.get("seconds")) for s in meta.get("steps", [])]
    print("steps: %s" % ", ".join("%s(%ss)" % (l, t) for l, t in steps))
    print("approvals: %d" % len(meta.get("approvals", [])))
    print("certificate shown: %s" % meta.get("certificateVisible"))
    print("errors: %s" % ([e for e in meta.get("events", []) if "error" in e.get("kind", "")] or "none"))
if os.path.exists(sys.argv[2]):
    print("usage: %s" % open(sys.argv[2]).read().strip().replace("\n", " "))
PYEOF

  # ---- the released note: copy outbox files written during this run ----------
  # Existing notes in the owner's outbox are read-only here and are never removed.
  OUTBOX_SRC="${SILENT_NIGHT_OUTBOX:-$HOME/SilentNight/outbox}"
  OUTBOX_DST="$EVIDENCE/room-ui/outbox"
  mkdir -p "$OUTBOX_DST"
  {
    echo "outbox: $OUTBOX_SRC"
    echo "copied at: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    if [ -d "$OUTBOX_SRC" ]; then
      found=0
      if [ -n "${RUN_MARKER:-}" ] && [ -e "$RUN_MARKER" ]; then
        while IFS= read -r f; do
          [ -n "$f" ] || continue
          found=1
          cp -p "$f" "$OUTBOX_DST/"
          sha256sum "$f"
          stat -c '%n %s bytes mode %a' "$f"
        done < <(find "$OUTBOX_SRC" -maxdepth 1 -type f -name '*.bin' -newer "$RUN_MARKER" 2>/dev/null | sort)
      fi
      [ "$found" = 1 ] || echo "(no outbox note written during this run)"
    else
      echo "(no outbox directory)"
    fi
  } >"$EVIDENCE/outbox-copy.txt" 2>&1
  log "outbox capture: $(grep -c 'bytes' "$EVIDENCE/outbox-copy.txt" 2>/dev/null || echo 0) note file(s) copied to $OUTBOX_DST"

  # ---- the canary search -----------------------------------------------------
  # The canary is planted in the room's chat. It must not be on the disk state.
  # The evidence folder itself is excluded on purpose: it is the run's own record.
  log "searching the disk state, /tmp and the outbox for the canary"
  CANARY="SNROOMCANARY-20261220-A1B2C3"
  CANARY_FILE="$EVIDENCE/canary-search.txt"
  {
    echo "canary present in evidence text: $(grep -rla -- "$CANARY" "$EVIDENCE/room-ui" 2>/dev/null | wc -l) evidence file(s) (expected: transcript/meta)"
    echo "searched at: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    echo
    for place in "${STATE_DIR:-}" "$HOME/.openclaw" /dev/shm "$HOME/SilentNight" /tmp; do
      [ -n "$place" ] || continue
      [ -e "$place" ] || continue
      hits="$(grep -rla -- "$CANARY" "$place" 2>/dev/null | grep -v "^$EVIDENCE/" | wc -l)"
      echo "$hits hits  $place"
    done
    echo
    echo "the room's own tmpfs state:"
    ls -la /dev/shm/silent-night-video 2>/dev/null || echo "  (absent)"
    ls -la /dev/shm/silent-night-room 2>/dev/null || echo "  (absent)"
    ls -la /dev/shm/silent-night-room-"$ROOM_NAME" 2>/dev/null || echo "  (absent)"
  } >"$CANARY_FILE" 2>&1
  CANARY_HITS="$(grep -c '^[1-9]' "$CANARY_FILE" || true)"
  if [ "${CANARY_HITS:-0}" -gt 0 ]; then
    log "WARNING: the canary was found in a disk/shm location; see $CANARY_FILE"
  else
    log "the canary was not found in the searched disk state, /tmp or outbox"
  fi

  # ---- what is left running --------------------------------------------------
  log "the room should be closed; checking the machine is as it was"
  openshell sandbox list 2>&1 | sed 's/^/  /' | tee -a "$EVIDENCE/sandboxes-after.txt" >/dev/null
  log "evidence written to $EVIDENCE"
  log "run finished"
}

cleanup() {
  [ "$CLEANED" = 1 ] && return 0
  CLEANED=1
  local left=()
  log "cleaning up"
  stop_ui
  stop_gateway
  close_room_cleanly || true
  stop_proxy
  if [ -n "${STATE_DIR:-}" ]; then rm -rf "$STATE_DIR" 2>/dev/null || true; fi
  if [ "${TMPFS_ROOM_STATE:-0}" = 1 ]; then rm -rf /dev/shm/silent-night-video 2>/dev/null || true; fi
  [ -n "${ROOM_DOWN_PROBLEM:-}" ] && left+=("$ROOM_DOWN_PROBLEM")
  if [ "${ROOM_STARTED:-0}" = 1 ] && sandbox_listed "$ROOM_NAME"; then left+=("sandbox '$ROOM_NAME' still listed"); fi
  if [ -e "/dev/shm/silent-night-room-$ROOM_NAME" ]; then left+=("state dir /dev/shm/silent-night-room-$ROOM_NAME remains"); fi
  if [ -f /dev/shm/silent-night-room-active ] && [ "$(cat /dev/shm/silent-night-room-active 2>/dev/null)" = "$ROOM_NAME" ]; then left+=("active room pointer still names $ROOM_NAME"); fi
  if [ -n "${STATE_DIR:-}" ] && [ -e "$STATE_DIR" ]; then left+=("clean profile $STATE_DIR remains"); fi
  if [ "${TMPFS_ROOM_STATE:-0}" = 1 ] && [ -e /dev/shm/silent-night-video ]; then left+=("/dev/shm/silent-night-video remains"); fi
  if [ -n "${GATEWAY_PID:-}" ] && kill -0 "$GATEWAY_PID" 2>/dev/null; then left+=("clean Gateway process $GATEWAY_PID still running"); fi
  if [ -n "${PROXY_PID:-}" ] && kill -0 "$PROXY_PID" 2>/dev/null; then left+=("Magpie proxy process $PROXY_PID still running"); fi
  if [ "${#left[@]}" -gt 0 ]; then
    log "LEFT BEHIND: $(IFS='; '; echo "${left[*]}")"
    return 1
  fi
  log "cleanup done"
  return 0
}

validate_export_dir() {
  [ -n "$EXPORT_DIR" ] || return 0
  if [ -e "$EXPORT_DIR" ] && [ ! -d "$EXPORT_DIR" ]; then
    echo "STOP: export directory is not a directory: $EXPORT_DIR" >&2
    return 1
  fi
  if ! mkdir -p "$EXPORT_DIR" 2>/dev/null; then
    echo "STOP: export directory is not writable: $EXPORT_DIR" >&2
    return 1
  fi
  local probe
  if ! probe="$(mktemp "$EXPORT_DIR/.sn-export-probe.XXXXXX" 2>/dev/null)"; then
    echo "STOP: export directory is not writable: $EXPORT_DIR" >&2
    return 1
  fi
  rm -f "$probe"
  EXPORT_DIR="$(cd "$EXPORT_DIR" && pwd)"
  return 0
}

# Copy the finished evidence folder into EXPORT_DIR, after cleanup. Every file
# is made world-readable and SHA256SUMS lists the checksums. The key file is
# never part of the evidence and is removed defensively if it ever appears.
export_evidence() {
  [ -n "$EXPORT_DIR" ] || return 0
  [ -n "${EVIDENCE:-}" ] && [ -d "$EVIDENCE" ] || return 0
  local base dest n key_base sums_tmp
  base="$(basename "$EVIDENCE")"
  dest="$EXPORT_DIR/$base"
  n=2
  while [ -e "$dest" ]; do dest="$EXPORT_DIR/$base-$n"; n=$((n+1)); done
  key_base="$(basename "$KEY_FILE")"
  log "exporting evidence to $dest"
  if ! mkdir -p "$dest" 2>/dev/null; then
    log "STOP: export directory is not writable: $EXPORT_DIR"
    return 1
  fi
  if ! (cd "$EVIDENCE" && find . -mindepth 1 -maxdepth 1 ! -name "$key_base" -exec cp -a {} "$dest/" \;) 2>/dev/null; then
    log "STOP: could not copy evidence into $dest"
    return 1
  fi
  find "$dest" -name "$key_base" -type f -delete 2>/dev/null || true
  chmod -R a+rX "$dest" 2>/dev/null || true
  if ! sums_tmp="$(mktemp "$EXPORT_DIR/.sn-sums.XXXXXX" 2>/dev/null)"; then
    log "STOP: could not write checksums in $dest"
    return 1
  fi
  if ! (cd "$dest" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 -r sha256sum >"$sums_tmp"); then
    rm -f "$sums_tmp"
    log "STOP: could not write checksums in $dest"
    return 1
  fi
  chmod a+r "$sums_tmp" 2>/dev/null || true
  if ! mv "$sums_tmp" "$dest/SHA256SUMS" 2>/dev/null; then
    rm -f "$sums_tmp"
    log "STOP: could not write checksums in $dest"
    return 1
  fi
  chmod a+r "$dest/SHA256SUMS" 2>/dev/null || true
  log "EXPORTED: $dest"
  return 0
}

on_exit() {
  local rc=$?
  cleanup || { [ "$rc" = 0 ] && rc=1; }
  export_evidence || { [ "$rc" = 0 ] && rc=1; }
  exit "$rc"
}

on_signal() {
  trap '' TERM INT HUP
  log "$1: stopping the run and cleaning up"
  cleanup || true
  write_run_evidence
  exit 143
}

# --------------------------------------------------------------------- main ----
SCRIPT_PATH="$(readlink -f -- "$0" 2>/dev/null || printf '%s' "$0")"
MODE="run"
while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) MODE="check" ;;
    --smoke) MODE="smoke" ;;
    --sequence) MODE="sequence" ;;
    --export)
      if [ "$#" -lt 2 ] || [ -z "$2" ] || [ "${2#--}" != "$2" ]; then
        echo "STOP: --export needs a directory" >&2
        exit 1
      fi
      EXPORT_DIR="$2"
      shift
      ;;
    --export=*)
      EXPORT_DIR="${1#--export=}"
      if [ -z "$EXPORT_DIR" ]; then
        echo "STOP: --export needs a directory" >&2
        exit 1
      fi
      ;;
    --help|-h)
      sed -n '2,35p' "$0"
      exit 0
      ;;
    *)
      echo "STOP: unknown argument: $1 (see --help)" >&2
      exit 1
      ;;
  esac
  shift
done

if [ -n "$EXPORT_DIR" ] && { [ "$MODE" = "check" ] || [ "$MODE" = "smoke" ]; }; then
  echo "STOP: --export is only for a full run or --sequence" >&2
  exit 1
fi

if [ "$MODE" = "sequence" ]; then
  validate_export_dir || exit 1
  echo "Silent Night sequence: check, smoke, then the full run"
  "$SCRIPT_PATH" --check || { echo "STOP: --check failed; smoke and the full run were not started" >&2; exit 1; }
  "$SCRIPT_PATH" --smoke || { echo "STOP: --smoke failed; the full run was not started" >&2; exit 1; }
  if [ -n "$EXPORT_DIR" ]; then
    exec "$SCRIPT_PATH" --export "$EXPORT_DIR"
  else
    exec "$SCRIPT_PATH"
  fi
fi

if [ "$MODE" = "check" ]; then
  run_check
  exit $?
fi

if [ "$MODE" = "smoke" ]; then
  run_smoke
  exit $?
fi

validate_export_dir || exit 1

if open_reason="$(room_open_reason)"; then
  echo "STOP: refusing to start: $open_reason" >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
EVIDENCE="$EVIDENCE_ROOT/run-$STAMP"
if [ -e "$EVIDENCE" ]; then EVIDENCE="$EVIDENCE-$$"; fi
mkdir -p "$EVIDENCE"
LOG="$EVIDENCE/run.log"
: >"$LOG"
rm -f "$EVIDENCE/stop-reason" "$EVIDENCE/usage.json"
: >"$EVIDENCE/proxy.log"
: >"$EVIDENCE/profile.log"
: >"$EVIDENCE/gateway.log"
: >"$EVIDENCE/room-ui.log"

trap 'on_signal SIGTERM' TERM
trap 'on_signal SIGINT' INT
trap 'on_signal SIGHUP' HUP
trap on_exit EXIT

SCRIPT_START=$(date +%s)
log "Silent Night run starting (budget ${MAX_SECONDS}s)"
log "repo: $REPO"
log "evidence: $EVIDENCE"

if [ -z "$MAGPIE_BASE_URL" ]; then
  die "MAGPIE_BASE_URL is empty. Set it at the top of this script (or in the environment) before running."
fi

# Everything the run needs must already be on the machine: this script installs
# nothing and changes no shared setting.
need_tool node node
need_tool openclaw openclaw
need_tool openshell openshell
need_tool openshell-prover openshell-prover
need_tool python3 python3
need_tool git git
need_tool curl curl
need_tool ssh ssh
need_tool docker docker
if [ "${#MISSING[@]}" -gt 0 ]; then
  die "missing tools: ${MISSING[*]}. Run this script with --check for the full list."
fi
if ! os_status_out="$(timeout 15 openshell status 2>&1)" || [[ "$os_status_out" != *Connected* ]]; then
  die "OpenShell's gateway does not answer. The room cannot open without it."
fi
if ! docker info >/dev/null 2>&1; then
  die "Docker does not answer as this user without sudo. The room cannot open."
fi
if [ ! -f "$GW_TOML" ] || ! grep -q 'ocsf_log' "$GW_TOML"; then
  die "gateway.toml has no ocsf_log sink ($GW_TOML). The refusal log would be missing; see room/README.md."
fi
gwlevel="$(gw_level)"
case "$gwlevel" in
  warn|error|off) ;;
  *) die "gateway log_level is '${gwlevel:-unset}' in $GW_TOML; the room needs warn, error or off. The script does not change gateway.toml; set it and restart openshell-gateway." ;;
esac
gw_level_applied || die "gateway.toml changed after openshell-gateway started; restart openshell-gateway first. The script does not change gateway.toml."

CHROME="$(find_chrome)" || die "no Chrome build found. Run --check for the list of expected paths."
export CHROME
find_pw_ffmpeg >/dev/null || die "Playwright's ffmpeg binary is missing for recordVideo. Run --check for the list."
WALZER="$(playwright_path || true)"
[ -n "$WALZER" ] || die "playwright-core is missing. Run 'sh tools/setup.sh' in $REPO."
export NODE_PATH="$WALZER"

[ -f "$REPO/plugin/silent-night/dist/index.js" ] || die "the plugin is not built. Run 'npm install && sh ../build.sh' in $REPO/plugin/silent-night."
[ -f "$REPO/room/policy/room-tool-only.yaml" ] || die "the tool-only sandbox policy is missing."
if grep -q 'local_model' "$REPO/room/policy/room-tool-only.yaml"; then
  die "the tool-only sandbox policy still has a local_model rule; the hosted room must have no model route in the sandbox."
fi
[ -f "$TAX_REPO/household/questions.md" ] || die "the household documents are missing at $TAX_REPO/household."

# ---- the host-side proxy: the only thing that reads the key ----------------
log "checking the Magpie key file and base URL (no model call)"
python3 "$REPO/plugin/tools/magpie_proxy.py" --check \
  --key-file "$KEY_FILE" --base-url "$MAGPIE_BASE_URL" >>"$EVIDENCE/proxy.log" 2>&1 \
  || die "the Magpie setup check failed. See $EVIDENCE/proxy.log"
log "starting the Magpie proxy on 127.0.0.1:$PROXY_PORT"
MAGPIE_BASE_URL="$MAGPIE_BASE_URL" nice -n "$NICE_LEVEL" python3 "$REPO/plugin/tools/magpie_proxy.py" \
  --key-file "$KEY_FILE" --base-url "$MAGPIE_BASE_URL" --port "$PROXY_PORT" \
  --stop-file "$EVIDENCE/stop-reason" --usage-file "$EVIDENCE/usage.json" \
  >>"$EVIDENCE/proxy.log" 2>&1 &
PROXY_PID=$!
for _ in $(seq 1 20); do
  if curl -fsS -m 2 "http://127.0.0.1:$PROXY_PORT/healthz" >/dev/null 2>&1; then break; fi
  kill -0 "$PROXY_PID" 2>/dev/null || die "the proxy stopped. See $EVIDENCE/proxy.log"
  sleep 0.5
done
curl -fsS -m 2 "http://127.0.0.1:$PROXY_PORT/healthz" >/dev/null 2>&1 \
  || die "the proxy did not come up. See $EVIDENCE/proxy.log"
log "proxy up (pid $PROXY_PID)"

# ---- the clean profile: its own state, its own Gateway port ----------------
STATE_DIR="$HOME/.openclaw/silent-night-video-profile"
rm -rf "$STATE_DIR"
log "writing the clean profile"
TMPFS_ROOM_STATE=1
python3 "$REPO/plugin/tools/demo_profile.py" \
  --state "$STATE_DIR" --port "$GATEWAY_PORT" --reset \
  --provider "$MODEL_PROVIDER" \
  --base-url "http://127.0.0.1:$PROXY_PORT/v1" \
  --primary "$ROOM_MODEL" \
  --hosted \
  --room-name "$ROOM_NAME" \
  --room-ui-port "$ROOM_UI_PORT" \
  --door-port "$DOOR_PORT" \
  >>"$EVIDENCE/profile.log" 2>&1 || die "could not write the clean profile. See $EVIDENCE/profile.log"
export OPENCLAW_STATE_DIR="$STATE_DIR"
export OPENCLAW_CONFIG_PATH="$STATE_DIR/openclaw.json"

# The room's own agent dir lives in its dedicated tmpfs folder, as the plugin requires.
mkdir -p /dev/shm/silent-night-video/agents/room/agent
chmod 700 /dev/shm/silent-night-video/agents/room /dev/shm/silent-night-video/agents/room/agent 2>/dev/null || true

# The profile lists the plugin in plugins.load.paths, so the clean Gateway loads
# it directly from the repo; no install record and no hot reload are needed.
openclaw config validate --json >>"$EVIDENCE/profile.log" 2>&1 \
  || die "the clean profile did not validate. See $EVIDENCE/profile.log"

log "starting the clean Gateway on 127.0.0.1:$GATEWAY_PORT"
nice -n "$NICE_LEVEL" openclaw gateway run --port "$GATEWAY_PORT" \
  >>"$EVIDENCE/gateway.log" 2>&1 &
GATEWAY_PID=$!
GATEWAY_UP=0
for _ in $(seq 1 60); do
  if curl -s -o /dev/null -m 2 "http://127.0.0.1:$GATEWAY_PORT/" 2>/dev/null; then GATEWAY_UP=1; break; fi
  kill -0 "$GATEWAY_PID" 2>/dev/null || break
  sleep 1
done
[ "$GATEWAY_UP" = 1 ] || die "the clean Gateway did not start. See $EVIDENCE/gateway.log"
log "Gateway up (pid $GATEWAY_PID)"

# ---- the run ----------------------------------------------------------------
ROOM_STARTED=1
log "driving the session (four questions, the internet attempt, the note, both cards, close)"
RUN_MARKER="$EVIDENCE/.run-start"
: >"$RUN_MARKER"
STARTED_AT=$(date +%s)
QUESTIONS_FILE="$TAX_REPO/household/questions.md" nice -n "$NICE_LEVEL" node "$REPO/plugin/tools/room_ui_run.cjs" \
  --url "http://127.0.0.1:$GATEWAY_PORT/" \
  --out "$EVIDENCE/room-ui" \
  >>"$EVIDENCE/room-ui.log" 2>&1 &
UI_PID=$!
STOP_REASON=""
# The slot is 30 minutes. Stop the driver on a key/rate/budget refusal, or
# before the run would overrun, so the machine is left cool and the evidence
# collected so far is kept.
while kill -0 "$UI_PID" 2>/dev/null; do
  if [ -s "$EVIDENCE/stop-reason" ]; then
    STOP_REASON="$(head -n1 "$EVIDENCE/stop-reason" | tr -d '\r')"
    log "STOP: $STOP_REASON"
    stop_ui
    break
  fi
  ELAPSED=$(( $(date +%s) - SCRIPT_START ))
  if [ "$ELAPSED" -ge "$MAX_SECONDS" ]; then
    STOP_REASON="the slot budget (${MAX_SECONDS}s) is spent"
    log "STOP: $STOP_REASON; stopping the session driver"
    stop_ui
    break
  fi
  sleep 1
done
wait "$UI_PID" 2>/dev/null
UI_RC=$?
ELAPSED=$(( $(date +%s) - STARTED_AT ))
log "the session driver finished with code $UI_RC after ${ELAPSED}s"
if [ -n "$STOP_REASON" ]; then
  log "stopped early: $STOP_REASON"
fi
if [ "$UI_RC" != 0 ] && [ -z "$STOP_REASON" ]; then
  log "the session driver reported a failure; the evidence is kept"
fi

if [ -n "$STOP_REASON" ] || [ "$UI_RC" != 0 ]; then
  # Early stop or driver failure: stop the Gateway and close the room first, so
  # the canary search and sandboxes-after.txt below see the machine after close.
  cleanup || true
fi
write_run_evidence

if [ -n "$STOP_REASON" ]; then
  exit 3
fi
exit "$UI_RC"
