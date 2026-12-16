"""Studio's local application and the API for the separately hosted web client."""

import os
import sqlite3
import subprocess
import sys
from contextlib import asynccontextmanager, closing
from functools import lru_cache
from pathlib import Path
from threading import BoundedSemaphore
from time import monotonic

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .isolation import isolated
from .jobs import CapacityError, JobStore
from .networks import inspect_network, parse_network
from .protection import PublicAccess
from .sampling import Draw, Locate, evaluate
from .study import Network, Study, estimate, prepare, run_public_study, run_study

ROOT = Path(__file__).resolve().parents[1]
routes = APIRouter(prefix="/api")
slice_slot = BoundedSemaphore(1)
report_slot = BoundedSemaphore(1)
render_slots = BoundedSemaphore(2)


@asynccontextmanager
async def lifespan(app):
    public = app.state.public
    default = "public.sqlite" if public else "runs.sqlite"
    path = Path(os.getenv("STUDIO_DB", ROOT / ".studio" / default))
    path.parent.mkdir(parents=True, exist_ok=True)
    # A separate SQLite lease releases on a crash and leaves progress writes unblocked.
    with closing(sqlite3.connect(str(path.resolve()) + ".lock", timeout=0)) as lease:
        try:
            lease.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as exc:
            raise RuntimeError(f"Cannot claim {path}. Run one Studio server per database.") from exc
        app.state.jobs = JobStore(path, run_public_study if public else run_study, public=public)
        try:
            yield
        finally:
            app.state.jobs.close()


def owner(request):
    return request.state.owner if request.app.state.public else "local"


@routes.post("/network")
def inspect(request: Request, data: Network):
    if request.app.state.public:
        return isolated("network", data.spec)
    return inspect_network(data.spec)


@routes.post("/estimate")
def estimate_run(request: Request, data: Study):
    if request.app.state.public:
        return isolated("estimate", data.model_dump())
    return estimate(data)


@routes.post("/sampling/names")
def sample_names(request: Request, data: Network):
    if request.app.state.public:
        return isolated("names", data.model_dump())
    return evaluate("names", data.model_dump(), public=False)


@routes.post("/sampling/locate")
def locate(request: Request, data: Locate):
    if request.app.state.public:
        return isolated("locate", data.model_dump())
    return evaluate("locate", data.model_dump(), public=False)


@routes.post("/sampling/draw")
def sample(request: Request, data: Draw):
    return isolated("draw" if request.app.state.public else "draw-local", data.model_dump())


@routes.post("/runs")
def submit(request: Request, data: Study):
    config = data.resolved()
    if request.app.state.public:
        # Recheck the complete scope even if a client bypasses the estimate endpoint.
        isolated("estimate", config)
    else:
        prepare(config)
    return request.app.state.jobs.submit(config, owner=owner(request), network=getattr(request.state, "network", None))


@routes.get("/runs")
def history(request: Request):
    return request.app.state.jobs.history(owner=owner(request))


@routes.get("/runs/{job}")
def status(request: Request, job: str):
    return request.app.state.jobs.status(job, owner=owner(request))


@routes.post("/runs/{job}/cancel")
def cancel(request: Request, job: str):
    return request.app.state.jobs.cancel(job, owner=owner(request))


@routes.get("/runs/{job}/result")
def result(request: Request, job: str):
    content = request.app.state.jobs.result_json(job, owner=owner(request))
    return Response(content=content, media_type="application/json")


@lru_cache(maxsize=64)
def native_svg(dot, public=False):
    # Only numeric labels from PlotMorseGraph are rendered. The client cannot submit DOT.
    command = ["dot", "-Tsvg"]
    if public:
        if len(dot) > 32_768:
            raise ValueError("This diagram is too large to render online.")
        if sys.platform == "linux":
            command = ["prlimit", "--as=268435456", "--cpu=5", "--", *command]
    if not render_slots.acquire(timeout=2):
        raise CapacityError("Another diagram is rendering. Retry in a moment.")
    try:
        output = subprocess.run(
            command, input=dot, capture_output=True, check=True, text=True, timeout=6 if public else 15
        ).stdout
    except FileNotFoundError as exc:
        raise HTTPException(503, "Graphviz is unavailable.") from exc
    except subprocess.SubprocessError as exc:
        raise HTTPException(503, "Graphviz could not render this diagram.") from exc
    finally:
        render_slots.release()
    return output[output.index("<svg") :]


@routes.get("/runs/{job}/parameters/{index}")
def parameter(request: Request, job: str, index: int):
    detail = request.app.state.jobs.detail(job, index, owner=owner(request))
    if "morse" in detail:
        morse = detail["morse"]
        try:
            morse["svg"] = native_svg(morse.pop("dot"), request.app.state.public)
        except (ValueError, HTTPException, CapacityError):
            # The raw graph, ranks and linked views remain useful if rendering fails.
            morse["svg"] = ""
            morse["renderError"] = "Diagram unavailable. The numerical graph is included in the JSON export."
    return detail


@routes.get("/runs/{job}/snapshot", response_class=HTMLResponse)
def snapshot(request: Request, job: str, index: int | None = None):
    from .snapshot import export_html

    record = status(request, job)
    if not report_slot.acquire(blocking=False):
        raise CapacityError("Another report is being prepared. Retry in a moment.")
    try:
        data = request.app.state.jobs.result(job, owner=owner(request))
        if index is not None:
            if not any(n["id"] == index for n in data["nodes"]):
                raise ValueError("The selected parameter is outside this run.")
            record["initial"] = index
        deadline = monotonic() + 90

        def detail(i):
            if request.app.state.public and monotonic() > deadline:
                raise ValueError("Report timed out. Export a smaller selection.")
            return parameter(request, job, i)

        html = export_html(ROOT / "dist", record, data, detail)
        return HTMLResponse(html, headers={"Content-Disposition": 'attachment; filename="Studio.html"'})
    finally:
        report_slot.release()


class Slice(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    axes: list[int] = Field(min_length=2, max_length=2)
    fixed: list[int] = Field(max_length=32)


@routes.post("/runs/{job}/parameters/{index}/slice")
def projection(request: Request, job: str, index: int, data: Slice):
    from .dynamics import compute_slice

    detail = request.app.state.jobs.detail(job, index, owner=owner(request))
    if "field" not in detail:
        raise ValueError("This run does not include a rook field.")
    shape = detail["field"]["shape"]
    if len(data.fixed) != len(shape) or any(not 0 <= c < n for c, n in zip(data.fixed, shape)):
        raise ValueError("Choose a valid coordinate for each axis of this grid.")
    if len(set(data.axes)) != 2 or any(a not in range(len(shape)) for a in data.axes):
        raise ValueError("Choose two distinct axes in the network.")
    config = status(request, job)["config"]
    args = dict(i=index, level=config["level"], axes=data.axes, fixed=data.fixed, morse=detail.get("morse"))
    if request.app.state.public:
        return isolated("slice", {"spec": config["spec"], **args})
    if not slice_slot.acquire(timeout=0.5):
        raise CapacityError("Another slice is computing. Retry in a moment.")
    try:
        pg, _ = parse_network(config["spec"])
        return compute_slice(pg, **args)
    finally:
        slice_slot.release()


def create_app(origin=None):
    public = origin is not None
    app = FastAPI(title="DSGRN Studio", lifespan=lifespan, openapi_url=None if public else "/openapi.json")
    app.state.public = public
    app.include_router(routes)
    app.add_middleware(GZipMiddleware, minimum_size=2048)

    @app.get("/healthz", include_in_schema=False)
    async def health():
        return {"status": "ok"}

    @app.exception_handler(ValueError)
    async def invalid(_, error):
        return JSONResponse({"detail": str(error)}, 422)

    @app.exception_handler(KeyError)
    async def absent(_, error):
        return JSONResponse({"detail": "This run or parameter is unavailable."}, 404)

    @app.exception_handler(CapacityError)
    async def busy(_, error):
        return JSONResponse({"detail": str(error)}, 429, headers={"Retry-After": "5"})

    if public:
        @app.exception_handler(RequestValidationError)
        async def malformed(_, error):
            return JSONResponse({"detail": "Invalid request fields. Check values and types."}, 422)

        app.add_middleware(PublicAccess, origin=origin)
        app.add_middleware(
            CORSMiddleware, allow_origins=[origin], allow_methods=["GET", "POST"],
            allow_headers=["Authorization", "Content-Type"], expose_headers=["Retry-After"],
        )
    else:
        @app.middleware("http")
        async def local_access(request, call_next):
            # Only the local UI should make browser requests against the research database.
            if request.url.path.startswith("/api/"):
                origin = request.headers.get("origin")
                site = request.headers.get("sec-fetch-site")
                if ((origin and origin != f"{request.url.scheme}://{request.headers['host']}")
                        or site in {"cross-site", "same-site"}):
                    return JSONResponse({"detail": "Use the local Studio interface."}, 403)
            response = await call_next(request)
            response.headers["X-Frame-Options"] = "DENY"
            response.headers["X-Content-Type-Options"] = "nosniff"
            if request.url.path.startswith("/api/"):
                response.headers["Cache-Control"] = "private, no-store"
            return response

        app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
        if (ROOT / "dist").is_dir():
            app.mount("/", StaticFiles(directory=ROOT / "dist", html=True), name="studio")
    return app


app = create_app()
