#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${GEMINI_API_KEY:-}" || -z "${MODREK_PASSWORD:-}" ]] || [[ ${#MODREK_PASSWORD} -lt 12 ]]; then
  echo "Add GEMINI_API_KEY and a 12+ character MODREK_PASSWORD via Codespaces Secrets, then restart."
  exit 0
fi
export WATAD_JOB_ROOT="${WATAD_JOB_ROOT:-$HOME/jobs}"
install -d -m 700 "$WATAD_JOB_ROOT"
if ! curl --silent --fail --max-time 2 http://127.0.0.1:8080/health >/dev/null; then
  umask 077
  nohup python studio/watad_server.py >"$HOME/.watad-server.log" 2>&1 </dev/null &
  pid=$!
  for _ in {1..20}; do
    curl --silent --fail --max-time 1 http://127.0.0.1:8080/health >/dev/null && break
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "WATAD did not start; inspect ~/.watad-server.log inside your private Codespace."
      exit 1
    fi
    sleep 1
  done
  curl --silent --fail --max-time 2 http://127.0.0.1:8080/health >/dev/null
fi
echo "WATAD Studio: https://${CODESPACE_NAME}-8080.app.github.dev/motion"
echo "Keep port 8080 private. Sign in as modrek with your private password."
