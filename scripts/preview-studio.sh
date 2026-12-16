#!/usr/bin/env bash
# Serve the same static files as GitHub Pages. The optional API preview uses a separate database.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
npm ci --prefix studio
if [[ "${1:-}" != "--hosted" ]]; then
  NEXT_PUBLIC_DSGRN_API_ORIGIN='' npm run verify
  echo "Studio is available at http://127.0.0.1:8915/dsgrn/"
  exec python3 -m http.server 8915 --bind 127.0.0.1 --directory out
fi
test -x studio/.venv/bin/python || { echo "Install the Studio environment in studio/.venv first." >&2; exit 1; }
export NEXT_PUBLIC_DSGRN_API_ORIGIN=http://127.0.0.1:8916
export STUDIO_ORIGIN=http://127.0.0.1:8915
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMBA_NUM_THREADS=1
export STUDIO_DB="$PWD/studio/.studio/preview.sqlite"
npm run verify
(
  cd studio
  exec .venv/bin/python -m uvicorn api.public:app --host 127.0.0.1 --port 8916 --workers 1 --no-proxy-headers --no-access-log
) &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true; wait "$api_pid" 2>/dev/null || true' EXIT
for attempt in {1..60}; do
  kill -0 "$api_pid"
  if curl -fsS "$NEXT_PUBLIC_DSGRN_API_ORIGIN/healthz" 2>/dev/null | grep -q '"ok"'; then
    echo "Studio is available at $STUDIO_ORIGIN/dsgrn/"
    studio/.venv/bin/python -m http.server 8915 --bind 127.0.0.1 --directory out
    exit
  fi
  sleep 0.5
done
echo "The local API did not start." >&2
exit 1
