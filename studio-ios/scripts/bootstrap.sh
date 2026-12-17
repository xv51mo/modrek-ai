#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" != Darwin ]]; then
  printf '%s\n' "An iOS build needs macOS and Xcode; this machine can only inspect the source." >&2
  exit 2
fi
command -v xcodegen >/dev/null || { echo 'Install XcodeGen (brew install xcodegen), then run this script again.' >&2; exit 2; }
command -v xcodebuild >/dev/null || { echo 'Install Xcode and select it with xcode-select.' >&2; exit 2; }
xcodegen generate
printf '%s\n' "Generated WatadStudio.xcodeproj. Open it in Xcode or use scripts/test-simulator.sh."
