"""Persistent Studio jobs with an owner-scoped cache and one worker at a time."""

import hashlib
import json
import multiprocessing
import sqlite3
import threading
import time
import uuid
from contextlib import closing
from pathlib import Path

# Bump when a change to the computation or result format invalidates cached runs.
_CACHE_VERSION = "3"
_STATUS = "id, config, state, done, total, stage, error, created, started, finished"

# Public service budgets. The local research scheduler retains its original limits.
_MAX_ACTIVE = 6
_WALL_SECONDS = 180
_DETAIL_BYTES = 4 * 1024**2
_SUMMARY_BYTES = 12 * 1024**2
_JOB_BYTES = 64 * 1024**2
_HISTORY_PER_OWNER = 24
_HISTORY_TOTAL = 512
_HISTORY_BYTES = 2 * 1024**3
_RETENTION_SECONDS = 7 * 86400
_SWEEP_SECONDS = 60


class CapacityError(Exception):
    """The public queue cannot accept another job yet."""


class _OutputTooLarge(Exception):
    pass


def _json(value):
    return json.dumps(value, allow_nan=False, separators=(",", ":"))


def _fail(db, job_id, message):
    # A concurrent cancellation or a successfully committed summary wins.
    db.execute(
        """UPDATE jobs SET state='failed', stage='Failed', error=?, finished=?
           WHERE id=? AND state='running'""",
        (message, time.time(), job_id),
    )


def _run(path, job_id, runner, public):
    """Run one configuration in a fresh child, writing progress directly to SQLite."""
    if public:
        from .isolation import limit_worker

        limit_worker()

    with closing(sqlite3.connect(path, isolation_level=None)) as db:
        db.execute("PRAGMA synchronous=NORMAL")
        output_bytes = 0

        def pack(value, limit):
            nonlocal output_bytes
            encoded = _json(value)
            # JSON uses ensure_ascii=True, so each character occupies one UTF-8 byte.
            output_bytes += len(encoded)
            if public and (len(encoded) > limit or output_bytes > _JOB_BYTES):
                raise _OutputTooLarge
            return encoded

        def progress(stage, done, total):
            db.execute(
                "UPDATE jobs SET stage=?, done=?, total=? WHERE id=? AND state='running'",
                (stage, int(done), int(total), job_id),
            )

        def save(index, detail):
            db.execute(
                """INSERT OR REPLACE INTO details(job_id, parameter, data)
                   SELECT id, ?, ? FROM jobs WHERE id=? AND state='running'""",
                (int(index), pack(detail, _DETAIL_BYTES), job_id),
            )

        try:
            row = db.execute(
                "SELECT config FROM jobs WHERE id=? AND state='running'", (job_id,)
            ).fetchone()
            if row is None:
                return
            summary = pack(runner(json.loads(row[0]), progress, save), _SUMMARY_BYTES)
            db.execute(
                """UPDATE jobs SET state='completed', stage='Completed', done=total,
                   result=?, output_bytes=?, finished=? WHERE id=? AND state='running'""",
                (summary, output_bytes, time.time(), job_id),
            )
        except _OutputTooLarge:
            _fail(db, job_id, "This output exceeds the public storage limit. Try a smaller study.")
        except Exception as exc:
            # Native exception strings can contain server paths or other private context.
            message = "Computation failed. Try a smaller study." if public else f"{type(exc).__name__}: {exc}"
            _fail(db, job_id, message)


def _status(row):
    item = dict(row)
    start = item.pop("started")
    end = item.pop("finished")
    item["elapsed"] = max(0.0, (end or time.time()) - start) if start is not None else 0.0
    item["config"] = json.loads(item["config"])
    return item


class JobStore:
    """Run an importable runner(config, progress, save) in a fresh process per job.

    SQLite stores the queue and all committed outputs. A monitor thread reaps
    workers, so a native crash or a forced cancellation cannot block the queue.
    Use a single JobStore per database and call close() on server shutdown.
    """

    def __init__(self, path: Path, runner, *, public=False):
        self._path = Path(path).resolve()
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._runner = runner
        self._public = public
        self._scope = "owner <> 'local'" if public else "owner = 'local'"
        self._condition = threading.Condition()
        self._closed = False
        self._active = None
        self._networks = {}
        self._db = sqlite3.connect(self._path, isolation_level=None, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, cache_key TEXT NOT NULL, config TEXT NOT NULL,
                state TEXT NOT NULL, stage TEXT NOT NULL, error TEXT,
                done INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
                created REAL NOT NULL, started REAL, finished REAL, result TEXT
            );
            CREATE INDEX IF NOT EXISTS by_state ON jobs(state);
            CREATE TABLE IF NOT EXISTS details (
                job_id TEXT NOT NULL, parameter INTEGER NOT NULL, data TEXT NOT NULL,
                PRIMARY KEY(job_id, parameter)
            ) WITHOUT ROWID;
        """)
        # Databases created by the single-user application remain private to local mode.
        columns = {row["name"] for row in self._db.execute("PRAGMA table_info(jobs)")}
        if "owner" not in columns:
            self._db.execute("ALTER TABLE jobs ADD COLUMN owner TEXT NOT NULL DEFAULT 'local'")
        if "output_bytes" not in columns:
            self._db.execute("ALTER TABLE jobs ADD COLUMN output_bytes INTEGER NOT NULL DEFAULT 0")
        self._db.executescript("""
            CREATE INDEX IF NOT EXISTS by_owner_config ON jobs(owner, cache_key);
            CREATE TRIGGER IF NOT EXISTS delete_job_details AFTER DELETE ON jobs
            BEGIN
                DELETE FROM details WHERE job_id=OLD.id;
            END;
            CREATE TRIGGER IF NOT EXISTS discard_partial_details AFTER UPDATE OF state ON jobs
            WHEN NEW.owner <> 'local' AND NEW.state IN ('failed', 'cancelled')
            BEGIN
                DELETE FROM details WHERE job_id=NEW.id;
            END;
        """)
        # Queued public inputs must go through current admission checks after an upgrade.
        if public:
            self._db.execute("DELETE FROM details WHERE job_id NOT IN (SELECT id FROM jobs)")
        interrupted = "state IN ('queued', 'running')" if public else "state='running'"
        self._db.execute(
            f"""UPDATE jobs SET state='failed', stage='Interrupted', finished=?,
                error='Studio stopped before this job finished. Submit again to retry.'
                WHERE {interrupted} AND {self._scope}""",
            (time.time(),),
        )
        self._sweep()
        self._monitor = threading.Thread(target=self._dispatch, name="studio-jobs", daemon=True)
        self._monitor.start()

    def _owner(self, owner):
        if self._public:
            if not isinstance(owner, str) or not owner or owner == "local":
                raise ValueError("Public Studio requires an individual owner.")
        elif owner != "local":
            raise ValueError("Local Studio cannot open public jobs.")
        return owner

    def _sweep(self):
        """Bound finished public runs by age, count and total serialized output size."""
        if self._public:
            self._db.execute(
                """WITH recent AS (
                       SELECT id, finished,
                           row_number() OVER (PARTITION BY owner ORDER BY finished DESC, rowid DESC) AS position,
                           row_number() OVER newest AS global_position,
                           sum(output_bytes) OVER newest AS bytes
                       FROM jobs WHERE owner <> 'local' AND finished IS NOT NULL
                       WINDOW newest AS (ORDER BY finished DESC, rowid DESC)
                   )
                   DELETE FROM jobs WHERE id IN (
                       SELECT id FROM recent WHERE finished <= ? OR position > ? OR global_position > ? OR bytes > ?
                   )""",
                (time.time() - _RETENTION_SECONDS, _HISTORY_PER_OWNER, _HISTORY_TOTAL, _HISTORY_BYTES),
            )

    def _dispatch(self):
        # Spawn instead of forking a multithreaded web server with native libraries loaded.
        context = multiprocessing.get_context("spawn")
        while True:
            with self._condition:
                if self._closed:
                    return
                self._sweep()
                row = self._db.execute(
                    f"SELECT id FROM jobs WHERE state='queued' AND {self._scope} ORDER BY rowid LIMIT 1"
                ).fetchone()
                if row is None:
                    self._condition.wait(timeout=_SWEEP_SECONDS if self._public else None)
                    continue
                job_id = row["id"]
                self._db.execute(
                    "UPDATE jobs SET state='running', stage='Starting', started=? WHERE id=?",
                    (time.time(), job_id),
                )
                worker = context.Process(target=_run, args=(self._path, job_id, self._runner, self._public))
                try:
                    worker.start()
                except Exception as exc:
                    message = "Could not start worker." if self._public else f"Could not start worker: {exc}"
                    _fail(self._db, job_id, message)
                    continue
                self._active = (job_id, worker)

            worker.join(timeout=_WALL_SECONDS if self._public else None)
            with self._condition:
                self._active = None
                if worker.is_alive():
                    worker.kill()
                    worker.join()
                    message = "Computation exceeded the public time limit."
                elif self._public:
                    message = "Worker stopped unexpectedly. Try a smaller study."
                else:
                    message = f"Worker exited unexpectedly (exit code {worker.exitcode})."
                _fail(self._db, job_id, message)
                worker.close()

    def submit(self, config: dict, *, owner="local", network=None) -> dict:
        owner = self._owner(owner)
        encoded = json.dumps(config, sort_keys=True, allow_nan=False, separators=(",", ":"))
        key = hashlib.sha256((_CACHE_VERSION + encoded).encode()).hexdigest()
        with self._condition:
            if self._closed:
                raise RuntimeError("Job store is closed")
            self._sweep()
            row = self._db.execute(
                f"""SELECT {_STATUS} FROM jobs WHERE owner=? AND cache_key=?
                    AND state IN ('queued', 'running', 'completed')""",
                (owner, key),
            ).fetchone()
            if row:
                return _status(row)
            if self._public:
                active = self._db.execute(
                    "SELECT id, owner FROM jobs WHERE owner <> 'local' AND state IN ('queued', 'running')"
                ).fetchall()
                if any(row["owner"] == owner for row in active):
                    raise CapacityError("Wait for your current run to finish or cancel it first.")
                if len(active) >= _MAX_ACTIVE:
                    raise CapacityError("The computation queue is full. Retry later.")
                # Keep only live network keys in memory. The database never records IP addresses.
                self._networks = {row["id"]: self._networks.get(row["id"]) for row in active}
                if network and list(self._networks.values()).count(network) >= 2:
                    raise CapacityError("Two runs are already active on this network. Retry later.")
            job_id = uuid.uuid4().hex
            self._db.execute(
                """INSERT INTO jobs(id, owner, cache_key, config, state, stage, created)
                   VALUES (?, ?, ?, ?, 'queued', 'Queued', ?)""",
                (job_id, owner, key, encoded, time.time()),
            )
            if self._public:
                self._networks[job_id] = network
            self._condition.notify()
            return self.status(job_id, owner=owner)

    def status(self, id: str, *, owner="local") -> dict:
        with self._condition:
            row = self._db.execute(
                f"SELECT {_STATUS} FROM jobs WHERE id=? AND owner=?", (id, self._owner(owner))
            ).fetchone()
        if row is None:
            raise KeyError(id)
        return _status(row)

    def history(self, *, owner="local") -> list[dict]:
        with self._condition:
            rows = self._db.execute(
                f"SELECT {_STATUS} FROM jobs WHERE owner=? ORDER BY rowid DESC", (self._owner(owner),)
            ).fetchall()
        return [_status(row) for row in rows]

    def detail(self, id: str, index: int, *, owner="local") -> dict:
        """Read one committed parameter, including while its job is running."""
        if not 0 <= index < 2**63:  # SQLite INTEGER range for a parameter ID.
            raise KeyError((id, index))
        with self._condition:
            row = self._db.execute(
                """SELECT data FROM details JOIN jobs ON jobs.id=details.job_id
                   WHERE job_id=? AND parameter=? AND owner=?""",
                (id, index, self._owner(owner)),
            ).fetchone()
        if row is None:
            raise KeyError((id, index))
        return json.loads(row["data"])

    def result_json(self, id: str, *, owner="local") -> str:
        with self._condition:
            row = self._db.execute(
                "SELECT result FROM jobs WHERE id=? AND owner=?", (id, self._owner(owner))
            ).fetchone()
        if row is None:
            raise KeyError(id)
        if row["result"] is None:
            raise ValueError("Job has no completed result")
        return row["result"]

    def result(self, id: str, *, owner="local") -> dict:
        return json.loads(self.result_json(id, owner=owner))

    def cancel(self, id: str, *, owner="local") -> dict:
        with self._condition:
            changed = self._db.execute(
                """UPDATE jobs SET state='cancelled', stage='Cancelled', finished=?
                   WHERE id=? AND owner=? AND state IN ('queued', 'running')""",
                (time.time(), id, self._owner(owner)),
            ).rowcount
            if changed and self._active and self._active[0] == id:
                # Native computations may never return to a Python signal handler.
                self._active[1].kill()
            return self.status(id, owner=owner)

    def close(self):
        with self._condition:
            if self._closed:
                return
            self._closed = True
            self._db.execute(
                f"""UPDATE jobs SET state='cancelled', stage='Cancelled', finished=?
                    WHERE state IN ('queued', 'running') AND {self._scope}""",
                (time.time(),),
            )
            if self._active:
                self._active[1].kill()
            self._condition.notify()
        self._monitor.join()
        self._db.close()
