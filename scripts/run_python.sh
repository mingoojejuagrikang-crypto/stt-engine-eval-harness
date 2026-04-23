#!/bin/sh
set -eu

if command -v python3 >/dev/null 2>&1; then
  if python3 -c "import openpyxl" >/dev/null 2>&1; then
    exec python3 "$@"
  fi
fi

CODEX_PYTHON="/Users/kangmingoo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"
if [ -x "$CODEX_PYTHON" ]; then
  exec "$CODEX_PYTHON" "$@"
fi

echo "python3 with openpyxl not found. Install openpyxl or use the bundled Codex runtime." >&2
exit 1
