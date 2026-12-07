#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for kind in "${@:-openhands browser computer}"; do
  for k in $kind; do docker build --build-arg KIND="$k" -t "modrek-$k:local" .; done
done
