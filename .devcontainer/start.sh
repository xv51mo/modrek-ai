#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env ]]; then
  cp .env.example .env
  chmod 600 .env
fi
if curl --fail --silent --output /dev/null --max-time 2 http://127.0.0.1:3000/api/status; then
  echo "MODREK AI is already running on port 3000."
  exit 0
fi
nohup env HOST=0.0.0.0 PORT=3000 node server.mjs > /tmp/modrek-ai.log 2>&1 < /dev/null &
pid=$!
for i in {1..15}; do
  if curl --fail --silent --output /dev/null --max-time 2 http://127.0.0.1:3000/api/status; then
    echo "MODREK AI started on port 3000. Keep its forwarded port private."
    if [[ -n "${CODESPACE_NAME:-}" && -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]]; then
      echo "Open: https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
    fi
    exit 0
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "MODREK AI failed to start. See /tmp/modrek-ai.log" >&2
    exit 1
  fi
  sleep 1
done
echo "MODREK AI did not become ready. See /tmp/modrek-ai.log" >&2
exit 1
