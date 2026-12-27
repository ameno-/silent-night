#!/bin/sh
# Stand-in for the ops thread's room/events.sh <room>: prints pre-reduced lines, one per line, nothing else.
# Times are spaced so each lands in its own 3 s bar when read from t0.
t=1000000
p() { echo "$1"; }
p "{\"time\": $t, \"kind\": \"net\", \"disposition\": \"allowed\", \"rule\": \"local_model\", \"program\": \"node\"}"
p "{\"time\": $((t+3100)), \"kind\": \"net\", \"disposition\": \"denied\", \"rule\": \"other\", \"program\": \"curl\"}"
p "{\"time\": $((t+6100)), \"kind\": \"door\", \"state\": \"open\"}"
p "{\"time\": $((t+9100)), \"kind\": \"net\", \"disposition\": \"allowed\", \"rule\": \"door\", \"program\": \"python3\"}"
p "{\"time\": $((t+12100)), \"kind\": \"door\", \"state\": \"closed\"}"
