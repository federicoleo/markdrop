#!/usr/bin/env bash
set -euo pipefail

OLLAMA_PORT="${OLLAMA_PORT:-11434}"

if ! command -v ollama >/dev/null 2>&1; then
  echo "Ollama is not installed or is not available in PATH." >&2
  exit 1
fi

if command -v curl >/dev/null 2>&1 &&
  curl -fsS --max-time 2 "http://127.0.0.1:${OLLAMA_PORT}/api/tags" >/dev/null 2>&1; then
  echo "Ollama server already running on 127.0.0.1:${OLLAMA_PORT}"
  exit 0
fi

# Treat an active local Ollama listener as success so the script is safe to rerun.
if command -v lsof >/dev/null 2>&1 &&
  lsof -nP -iTCP:"${OLLAMA_PORT}" -sTCP:LISTEN -c ollama >/dev/null 2>&1; then
  echo "Ollama server already running on 127.0.0.1:${OLLAMA_PORT}"
  exit 0
fi

if command -v lsof >/dev/null 2>&1 &&
  lsof -nP -iTCP:"${OLLAMA_PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port ${OLLAMA_PORT} is already in use, but the process is not responding like Ollama." >&2
  lsof -nP -iTCP:"${OLLAMA_PORT}" -sTCP:LISTEN >&2
  exit 1
fi

exec ollama serve
