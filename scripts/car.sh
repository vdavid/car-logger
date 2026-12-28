#!/usr/bin/env bash
# Talks to the app's debug server on the phone, from the laptop, over SSH.
#   scripts/car.sh STATUS
#   scripts/car.sh "REQ 7E0 2128" "RAW ATRV"      # each argument is one line of the protocol
# The token goes over the SSH channel only: never argv, never the phone's disk.
set -euo pipefail
cd "$(dirname "$0")/.."
{ printf 'AUTH %s\n' "$(cat android/debug-token.txt)"; printf '%s\n' "$@" QUIT; } | ssh -o ConnectTimeout=10 -W 127.0.0.1:27418 pixel
