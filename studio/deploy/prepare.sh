#!/usr/bin/env bash
# Prepare an unpacked release on Ubuntu using its system Python. Leave the live service alone.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMBA_NUM_THREADS=1
export CMAKE_BUILD_PARALLEL_LEVEL=2 MPLBACKEND=Agg
command -v dot
command -v prlimit
command -v g++
test -f dist/index.html
test ! -e .venv
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.lock
.venv/bin/python -m pip check
.venv/bin/python -m pytest -q
