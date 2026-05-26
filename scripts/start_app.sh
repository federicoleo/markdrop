#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -d ".venv" ]; then
  source .venv/bin/activate
elif [ -d ".venv-sdk" ]; then
  source .venv-sdk/bin/activate
fi

if ! python -c "import uvicorn" >/dev/null 2>&1; then
  echo "Missing dependencies. Run: python -m pip install -r requirements.txt" >&2
  exit 1
fi

exec python -m uvicorn app.main:app --host "${APP_HOST:-127.0.0.1}" --port "${APP_PORT:-8000}" --reload
