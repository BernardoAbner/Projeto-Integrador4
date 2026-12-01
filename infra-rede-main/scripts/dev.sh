#!/usr/bin/env bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"
if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi
API_PORT="${API_PORT:-8011}"
WEB_PORT="${WEB_PORT:-3000}"
export BACKEND_URL="http://127.0.0.1:$API_PORT"
mkdir -p .logs
uv sync --project backend
(cd frontend && npm ci)
uv run --project backend uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port "$API_PORT" > .logs/backend.log 2>&1 &
API_PID=$!
cleanup() { kill "$API_PID" 2>/dev/null || true; }
trap cleanup EXIT INT TERM
if ! uv run --project backend python - "$BACKEND_URL" <<'PY'
import sys
import time
import urllib.request

for _ in range(40):
    try:
        with urllib.request.urlopen(sys.argv[1] + "/api/scenarios", timeout=1):
            break
    except OSError:
        time.sleep(0.5)
else:
    raise SystemExit("A API não ficou pronta; veja os logs abaixo.")
PY
then
  cat .logs/backend.log
  exit 1
fi
printf 'API: %s/docs\nAplicação: http://localhost:%s\nLogs API: .logs/backend.log\n' "$BACKEND_URL" "$WEB_PORT"
cd frontend
npm run dev -- --port "$WEB_PORT"
