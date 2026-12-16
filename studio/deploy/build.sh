#!/usr/bin/env bash
# Package API source and the standalone assets used by report exports.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMBA_NUM_THREADS=1
export VITE_API_ORIGIN=''
test -x .venv/bin/python
npm ci
npm test
npm run build
.venv/bin/python -m pytest -q
# No databases, virtual environments, browser keys or machine-specific settings.
mkdir -p .studio
export COPYFILE_DISABLE=1
tar -czf .studio/studio-api.tar.gz api/*.py tests/*.py pytest.ini requirements.lock deploy/prepare.sh deploy/dsgrn-studio.service deploy/Caddyfile dist
.venv/bin/python - <<'PY'
from hashlib import file_digest
from pathlib import Path

release = Path(".studio/studio-api.tar.gz")
with release.open("rb") as bundle:
    digest = file_digest(bundle, "sha256").hexdigest()
print(digest, release)
PY
