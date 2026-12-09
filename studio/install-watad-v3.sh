#!/usr/bin/env bash
# Runtime dependencies are isolated from the legacy MoneyPrinterTurbo installation.
set -euo pipefail
cd "$(dirname "$0")"
R="$HOME/.cache/watad-v3"
mkdir -p "$R"
command -v npm >/dev/null || { echo "Node.js/npm is required in this Codespace"; exit 1; }
# Pin tested-compatible package major/minor; lock exact resolved font package versions.
if [ ! -f "$R/package-lock.json" ]; then
  npm install --prefix "$R" --save-exact --ignore-scripts --no-audit --no-fund \
    gsap@3.13.0 three@0.180.0 lucide-static@0.468.0 \
    @fontsource/ibm-plex-sans-arabic@5 @fontsource/cairo@5
else
  npm ci --prefix "$R" --ignore-scripts --no-audit --no-fund
fi
python3 -m pip install --target "$R/python" --upgrade playwright==1.51.0
if ! command -v chromium >/dev/null && ! command -v google-chrome >/dev/null; then
  PYTHONPATH="$R/python" python3 -m playwright install --with-deps chromium
fi
python3 watad_v3.py --seed
python3 watad_v3.py --self-test
echo "WATAD V3 RUNTIME VERIFIED (local smoke test, not publishing approval)"
