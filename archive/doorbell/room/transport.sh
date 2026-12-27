#!/bin/bash
# One receipt line for the SSH transport the owner reaches this host on. It reads the local sshd
# configuration without changing sshd's config or log level. At LogLevel INFO sshd does not log the
# kex actually negotiated for a connection, so the line says "server offers", never "negotiated".
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
if [ -x /usr/sbin/sshd ]; then SSHD=/usr/sbin/sshd; else SSHD=$(command -v sshd 2>/dev/null || true); fi
[ -n "$SSHD" ] || { echo "Transport: unavailable (sshd not found)"; exit 0; }
VER=$("$SSHD" -V 2>&1 | head -1 | sed -E 's/, OpenSSL.*//')
T=$("$SSHD" -T 2>/dev/null) || T=""
[ -n "$T" ] || T=$(sudo -n "$SSHD" -T 2>/dev/null) || T=""
KEX=$(printf '%s\n' "$T" | awk '$1=="kexalgorithms"{print $2; exit}')
if [ -z "$VER" ]; then
  echo "Transport: unavailable (could not read sshd version)"
  exit 0
fi
if [ -z "$KEX" ]; then
  echo "Transport: $VER; server offers unavailable (could not read sshd -T)"
  exit 0
fi
FIRST=${KEX%%,*}
case "$FIRST" in
  mlkem768x25519-sha256|sntrup761x25519-sha512) PQ="post-quantum first ($FIRST)" ;;
  *) PQ="post-quantum not first (first is $FIRST)" ;;
esac
echo "Transport: $VER; server offers (in order): $KEX; $PQ."
