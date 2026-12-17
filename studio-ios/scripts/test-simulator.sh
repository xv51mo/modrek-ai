#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# -eq 1 ]] || { echo 'Usage: scripts/test-simulator.sh "platform=iOS Simulator,id=<UDID>"' >&2; exit 2; }
scripts/bootstrap.sh
xcodebuild -project WatadStudio.xcodeproj -scheme WatadStudio -destination "$1" CODE_SIGNING_ALLOWED=NO test
