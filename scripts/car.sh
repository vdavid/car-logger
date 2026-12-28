#!/usr/bin/env bash
# Talks to the app's debug server on the phone, from a computer.
#   scripts/car.sh STATUS
#   scripts/car.sh "REQ 7E0 2128" "RAW ATRV"      # each argument is one line of the protocol
# Over SSH to the host `pixel`, or to $CAR_PHONE. With CAR_PHONE=adb, over USB debugging.
# The token goes over the channel only: never argv, never the phone's disk.
set -euo pipefail
cd "$(dirname "$0")/.."
token=android/debug-token.txt
if [[ ! -s $token ]]; then
	echo "No $token, so the app has no debug server. Make one, then build and install again: openssl rand -hex 32 > $token" >&2
	exit 1
fi
phone=${CAR_PHONE:-pixel}
if [[ $phone == adb ]]; then
	adb forward tcp:27418 tcp:27418 >/dev/null
	connect=(nc 127.0.0.1 27418)
else
	connect=(ssh -o ConnectTimeout=10 -W 127.0.0.1:27418 "$phone")
fi
{ printf 'AUTH %s\n' "$(cat "$token")"; printf '%s\n' "$@" QUIT; } | "${connect[@]}"
