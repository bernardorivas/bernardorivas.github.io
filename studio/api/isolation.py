"""Run public native calculations outside the HTTP process, with bounded concurrency."""

import json
import os
import subprocess
import sys
from pathlib import Path
from threading import BoundedSemaphore

from .jobs import CapacityError

# Only one extra native operation can run alongside the study worker.
_slot = BoundedSemaphore(1)


def limit_worker(cpu=150, memory=2304):
    """The Linux service also caps aggregate memory, tasks and CPU for the entire unit."""
    import resource

    def cap(which, maximum):
        _, hard = resource.getrlimit(which)
        value = maximum if hard == resource.RLIM_INFINITY else min(hard, maximum)
        resource.setrlimit(which, (value, value))

    cap(resource.RLIMIT_CORE, 0)
    cap(resource.RLIMIT_CPU, cpu)
    cap(resource.RLIMIT_NOFILE, 128)
    if sys.platform == "linux":
        cap(resource.RLIMIT_AS, memory * 1024**2)


def isolated(task, payload):
    if not _slot.acquire(timeout=1):
        raise CapacityError("The server is busy. Retry in a moment.")
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "api.isolation", task],
            cwd=Path(__file__).resolve().parents[1],
            env={**os.environ, "OPENBLAS_NUM_THREADS": "1", "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"},
            input=json.dumps(payload, allow_nan=False).encode(),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout={"slice": 30, "draw": 30, "draw-local": 90}.get(task, 10),
        )
        if proc.returncode:
            raise ValueError("This calculation exceeded the service limits or failed.")
        output = json.loads(proc.stdout)
        if "error" in output:
            raise ValueError(output["error"])
        return output["result"]
    except subprocess.TimeoutExpired as exc:
        raise CapacityError("Calculation timed out. Try a smaller selection.") from exc
    finally:
        _slot.release()


def _compute(task, data):
    from .networks import inspect_network, parse_network
    from .study import Study, estimate

    if task == "network":
        return inspect_network(data, public=True)
    if task == "estimate":
        return estimate(Study.model_validate(data), public=True)
    if task in ("names", "locate", "draw", "draw-local"):
        from .sampling import evaluate

        return evaluate(task.removesuffix("-local"), data, public=task != "draw-local")
    if task == "slice":
        from .dynamics import compute_slice

        pg, _ = parse_network(data.pop("spec"), public=True)
        return compute_slice(pg, **data)
    raise ValueError("Unknown computation.")


if __name__ == "__main__":
    task = sys.argv[1]
    if task == "draw-local" and sys.platform == "win32":
        pass  # The parent process still enforces the wall clock timeout.
    elif task == "draw-local":
        limit_worker(80, 2048)
    elif task in ("slice", "draw"):
        limit_worker(25, 1280)
    else:
        limit_worker(8, 768)
    try:
        print(json.dumps({"result": _compute(task, json.load(sys.stdin))}, allow_nan=False))
    except ValueError as exc:
        print(json.dumps({"error": str(exc)[:300]}))
