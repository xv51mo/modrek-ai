#!/usr/bin/env bash
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
if [ -z "${CODESPACE_NAME:-}" ] || [ -z "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
  echo "This launcher is intended for GitHub Codespaces only."
  exit 0
fi
missing=""
for name in GROQ_API_KEY MODREK_PASSWORD; do
  if [ -z "${!name:-}" ]; then missing="$missing $name"; fi
done
if [ -z "${PIXABAY_API_KEY:-}" ] && [ -z "${PEXELS_API_KEY:-}" ]; then
  missing="$missing PIXABAY_API_KEY (or PEXELS_API_KEY)"
fi
if [ -n "$missing" ]; then
  echo "Missing Codespaces secrets:$missing"
  echo "Add them at https://github.com/settings/codespaces, stop and restart your codespace."
  exit 0
fi
if [ "${#MODREK_PASSWORD}" -lt 12 ]; then
  echo "MODREK_PASSWORD must be at least 12 characters."
  exit 0
fi
export PORT=8080
export RENDER_EXTERNAL_URL="https://${CODESPACE_NAME}-8080.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
export PYTHONPATH="/MoneyPrinterTurbo"
if python3 -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=2).read()' >/dev/null 2>&1; then
  echo "MODREK Studio: $RENDER_EXTERNAL_URL"
  exit 0
fi
mkdir -p /opt/modrek
cp "$root/studio/index.html" /opt/modrek/index.html
cd /MoneyPrinterTurbo
nohup python3 "$root/studio/render-start.py" > /tmp/modrek-server.log 2>&1 < /dev/null &
pid=$!
for i in $(seq 1 25); do
  if python3 -c 'import urllib.request; urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=2).read()' >/dev/null 2>&1; then
    echo "MODREK Studio: $RENDER_EXTERNAL_URL"
    echo "Keep forwarded port 8080 PRIVATE. Login: modrek; password: your Codespaces secret."
    exit 0
  fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done
echo "MODREK did not become ready. Check /tmp/modrek-server.log in this private codespace."
exit 0
