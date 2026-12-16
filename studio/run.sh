#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ ! -f dist/index.html ]] || ! grep -q 'src="/assets/' dist/index.html; then
  npm ci
  VITE_API_ORIGIN='' npm run build
fi
exec python -m uvicorn api.main:app --host 127.0.0.1 --port "${PORT:-3000}" --workers 1 --no-proxy-headers
