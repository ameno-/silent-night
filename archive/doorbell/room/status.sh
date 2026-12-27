#!/bin/bash
# What is running. Usage: room/status.sh [--url]   (--url prints only the Control UI link, with the room token)
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
if [ "${1:-}" = --url ]; then
  [ -s "$STATE/token" ] || die "room is not up"
  echo "Control UI:  http://127.0.0.1:$UI_PORT/#token=$(cat "$STATE/token")"
  echo "Incognito:   open the link, click \"New session\" (+), then switch on \"Incognito\" before the first message."
  exit 0
fi
yn(){ if "$@"; then echo yes; else echo no; fi; }
echo "room '$ROOM_NAME'"
echo "  sandbox ready:       $(yn room_ready)"
echo "  mode:                $(cut -d'|' -f1 "$STATE/want" 2>/dev/null || echo -)"
echo "  create/forward proc: $(yn alive "$(pidof_file "$STATE/create.pid")")"
echo "  Control UI (HTTP):   $(ui_code)"
echo "  forwarder $FWD_ADDR:$FWD_PORT: $(yn sh -c "ss -ltn 'sport = :$FWD_PORT' | grep -q $FWD_ADDR:$FWD_PORT")  (started by up.sh: $(yn test -s "$STATE/fwd.pid"))"
echo "  model server $MODEL_ADDR: $(yn curl -s -m 3 http://$MODEL_ADDR/v1/models -o /dev/null)"
if room_ready; then
  echo "  door:                $(openshell sandbox get "$ROOM_NAME" --policy-only 2>/dev/null | grep -qE '^  door:' && echo open || echo closed)"
  for s in agent_policy_proposals_enabled ocsf_json_enabled; do echo "  $s: $(openshell settings get "$ROOM_NAME" 2>/dev/null | awk -v k=$s '$1==k{print $3}')"; done
fi
echo "  audit file:          $( [ -f "$AUDIT_FILE" ] && echo "$AUDIT_FILE ($(wc -l <"$AUDIT_FILE") lines)" || echo missing)"
for c in $(docker ps --format '{{.Names}}' | grep "^openshell-default--$ROOM_NAME-" | grep -v supervisor); do
  d=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' "$c").scope
  echo "  memory limit / swap limit / swap used: $(cat $d/memory.max) / $(cat $d/memory.swap.max) / $(cat $d/memory.swap.current) bytes"
done
echo "  gateway log_level:   $(gw_level)"
[ -z "$(swap_note)" ] || swap_note
