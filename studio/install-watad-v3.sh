#!/usr/bin/env bash
# Runtime dependencies are isolated from the legacy MoneyPrinterTurbo installation.
set -euo pipefail
cd "$(dirname "$0")"
R="$HOME/.cache/watad-v3"
mkdir -p "$R"
# Debian-based MoneyPrinterTurbo containers lack Node and Chromium by default.
apt_install() {
  if [ "$(id -u)" = 0 ]; then
    apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@"
  else
    sudo apt-get update && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@"
  fi
}
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  apt_install nodejs npm
fi
# Pin tested-compatible package major/minor; lock exact resolved font package versions.
if [ ! -f "$R/package-lock.json" ]; then
  npm install --prefix "$R" --save-exact --ignore-scripts --no-audit --no-fund \
    gsap@3.13.0 three@0.180.0 lucide-static@0.468.0 \
    @fontsource/ibm-plex-sans-arabic@5.3.1 @fontsource/cairo@5.3.1
else
  npm ci --prefix "$R" --ignore-scripts --no-audit --no-fund
fi
python3 -m pip install --target "$R/python" --upgrade playwright==1.51.0
if ! command -v chromium >/dev/null && ! command -v google-chrome >/dev/null; then
  # Debian's own Chromium package resolves its current system dependencies.
  # Avoid Playwright's fallback Ubuntu package list (obsolete ttf-* names).
  os_id="$(. /etc/os-release && printf '%s' "$ID")"
  if [ "$os_id" = debian ]; then
    apt_install chromium fonts-unifont fonts-dejavu-core
    chromium --version
  else
    PYTHONPATH="$R/python" python3 -m playwright install --with-deps chromium
  fi
fi
# Verify rendering before downloading the local image catalog.
python3 watad_v3.py --self-test
python3 watad_v3.py --seed
echo "WATAD V3 RUNTIME VERIFIED (local smoke test, not publishing approval)"
