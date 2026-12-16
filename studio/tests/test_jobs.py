"""Exercise real spawned workers with a small, deterministic computation."""

import os
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest

from api import jobs
from api.jobs import CapacityError, JobStore


def run(config, progress, save):
    progress("Computing", 0, 2)
    save(7, {"index": 7, "cells": [1, 4]})
    progress("First parameter saved", 1, 2)
    mode = config.get("mode")
    if mode == "blocked":
        time.sleep(60)  # No progress or cancellation callbacks during native work.
    elif mode == "error":
        raise ValueError("Invalid selection")
    elif mode == "crash":
        os._exit(17)  # Bypass exception handling just as a native crash would.
    save(42, {"index": 42, "cells": [6]})
    progress("Finished parameters", 2, 2)
    return {"pid": os.getpid(), "nodes": [7, 42], "edges": [[7, 42]]}


@pytest.fixture
def store(tmp_path):
    jobs = JobStore(tmp_path / "studio.sqlite", run)
    try:
        yield jobs
    finally:
        jobs.close()


def wait(store, job_id, state="completed", stage=None, *, owner="local"):
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        status = store.status(job_id, owner=owner)
        if status["state"] == state and (stage is None or status["stage"] == stage):
            return status
        if status["state"] in {"failed", "cancelled", "completed"}:
            break
        time.sleep(0.015)
    pytest.fail(f"Expected {state}, last status was {status}")


def test_results_survive_restart_and_reuse_equivalent_configs(store, tmp_path):
    config = {"selection": {"ids": [7, 42], "level": 3}, "name": "A"}
    job = store.submit(config)
    status = wait(store, job["id"])
    assert status["done"] == status["total"] == 2
    assert status["elapsed"] > 0 and status["error"] is None
    assert store.cancel(job["id"]) == status
    result = store.result(job["id"])
    assert result["pid"] != os.getpid()
    assert result["edges"] == [[7, 42]]
    store.close()

    reopened = JobStore(tmp_path / "studio.sqlite", run)
    try:
        again = reopened.submit({"name": "A", "selection": {"level": 3, "ids": [7, 42]}})
        assert again == status
        assert reopened.history() == [status]
        assert reopened.result(job["id"]) == result
        assert reopened.detail(job["id"], 42) == {"index": 42, "cells": [6]}
        for index in (1, -1, 2**70):
            with pytest.raises(KeyError):
                reopened.detail(job["id"], index)
    finally:
        reopened.close()


def test_progress_deduplication_and_cancelling_both_kinds_of_work(store):
    with ThreadPoolExecutor(max_workers=4) as pool:
        ids = {j["id"] for j in pool.map(store.submit, [{"mode": "blocked"}] * 8)}
    (job_id,) = ids
    status = wait(store, job_id, "running", "First parameter saved")
    assert (status["done"], status["total"]) == (1, 2)
    assert store.detail(job_id, 7)["cells"] == [1, 4]
    with pytest.raises(ValueError):
        store.result(job_id)

    skipped = store.submit({"mode": "skip"})
    queued = store.submit({"mode": "next"})
    assert store.cancel(skipped["id"])["state"] == "cancelled"
    assert store.status(queued["id"])["state"] == "queued"
    assert store.cancel(job_id)["state"] == "cancelled"
    wait(store, queued["id"])
    assert [j["state"] for j in store.history()] == ["completed", "cancelled", "cancelled"]
    assert store.submit({"mode": "blocked"})["id"] != job_id


@pytest.mark.parametrize("mode,message", [("error", "Invalid selection"), ("crash", "17")])
def test_failed_worker_does_not_block_next_job(store, mode, message):
    failed = store.submit({"mode": mode})
    valid = store.submit({})
    assert message in wait(store, failed["id"], "failed")["error"]
    wait(store, valid["id"])
    assert store.submit({"mode": mode})["id"] != failed["id"]


def test_unknown_jobs(store):
    for operation in (store.status, store.cancel, store.result):
        with pytest.raises(KeyError):
            operation("absent")
    with pytest.raises(KeyError):
        store.detail("absent", 7)


@pytest.fixture
def public(tmp_path):
    store = JobStore(tmp_path / "public.sqlite", run, public=True)
    try:
        yield store
    finally:
        store.close()


def test_public_cannot_use_local_owner_or_read_other_runs(public):
    for operation in (public.history, lambda: public.submit({}), lambda: public.history(owner="")):
        with pytest.raises(ValueError):
            operation()
    first = public.submit({}, owner="alice")["id"]
    status = wait(public, first, owner="alice")
    assert public.submit({}, owner="alice") == status
    assert public.history(owner="bob") == []
    assert "owner" not in status
    for operation in (public.status, public.cancel, public.result):
        with pytest.raises(KeyError):
            operation(first, owner="bob")
    with pytest.raises(KeyError):
        public.detail(first, 7, owner="bob")
    second = public.submit({}, owner="bob")["id"]
    assert first != second
    assert public.history(owner="alice") == [status]
    assert wait(public, second, owner="bob") == public.history(owner="bob")[0]


def test_public_queue_limits_and_cancellation_are_owner_scoped(public):
    config = {"mode": "blocked"}
    with ThreadPoolExecutor(max_workers=4) as pool:
        ids = {job["id"] for job in pool.map(lambda _: public.submit(config, owner="alice"), range(8))}
    (first,) = ids
    wait(public, first, "running", "First parameter saved", owner="alice")
    with pytest.raises(KeyError):
        public.cancel(first, owner="bob")
    assert public.status(first, owner="alice")["state"] == "running"
    with pytest.raises(CapacityError):
        public.submit({}, owner="alice")
    queued = [public.submit({}, owner=str(i))["id"] for i in range(5)]
    with pytest.raises(CapacityError):
        public.submit({}, owner="bob")
    assert public.cancel(queued[0], owner="0")["state"] == "cancelled"
    assert public.submit({}, owner="bob")["state"] == "queued"
    assert public.cancel(first, owner="alice")["state"] == "cancelled"
    with pytest.raises(KeyError):
        public.detail(first, 7, owner="alice")


@pytest.mark.parametrize("mode,private", [("error", "Invalid selection"), ("crash", "17")])
def test_public_failure_hides_internal_details_and_removes_partial_results(public, mode, private):
    failed = public.submit({"mode": mode}, owner="alice")["id"]
    error = wait(public, failed, "failed", owner="alice")["error"]
    assert error and private not in error
    with pytest.raises(KeyError):
        public.detail(failed, 7, owner="alice")


def test_public_timeout_reaps_worker_and_advances_queue(public, monkeypatch):
    monkeypatch.setattr(jobs, "_WALL_SECONDS", 1)
    first = public.submit({"mode": "blocked"}, owner="alice")["id"]
    second = public.submit({}, owner="bob")["id"]
    assert "time limit" in wait(public, first, "failed", owner="alice")["error"]
    wait(public, second, owner="bob")


def limited_run(config, progress, save):
    # Reduce one budget inside the spawned process to avoid a large fixture.
    setattr(jobs, config["limit"], 10)
    save(7, "123456789" if config["limit"] == "_DETAIL_BYTES" else "1234")
    return "5678" if config["limit"] == "_JOB_BYTES" else "123456789"


@pytest.mark.parametrize("limit", ["_DETAIL_BYTES", "_SUMMARY_BYTES", "_JOB_BYTES"])
def test_public_output_limits_discard_partial_runs(tmp_path, limit):
    store = JobStore(tmp_path / "sizes.sqlite", limited_run, public=True)
    try:
        job = store.submit({"limit": limit}, owner="alice")
        assert "storage limit" in wait(store, job["id"], "failed", owner="alice")["error"]
        with pytest.raises(KeyError):
            store.detail(job["id"], 7, owner="alice")
    finally:
        store.close()


def test_private_database_migration_and_public_recovery(tmp_path):
    path = tmp_path / "original.sqlite"
    with closing(sqlite3.connect(path, isolation_level=None)) as db:
        db.executescript("""
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY, cache_key TEXT NOT NULL, config TEXT NOT NULL,
                state TEXT NOT NULL, stage TEXT NOT NULL, error TEXT,
                done INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
                created REAL NOT NULL, started REAL, finished REAL, result TEXT
            );
            INSERT INTO jobs(id,cache_key,config,state,stage,created,finished,result)
                VALUES ('original','hash','{}','completed','Completed',0,1,'42');
        """)
    store = JobStore(path, run, public=True)
    try:
        assert store.history(owner="alice") == []
        with pytest.raises(KeyError):
            store.result("original", owner="alice")
    finally:
        store.close()
    with closing(sqlite3.connect(path, isolation_level=None)) as db:
        db.executescript("""
            INSERT INTO jobs(id,owner,cache_key,config,state,stage,created)
                VALUES ('old','alice','hash','{}','queued','Queued',0);
            INSERT INTO details VALUES ('orphan',7,'42');
        """)
    public = JobStore(path, run, public=True)
    try:
        assert public.status("old", owner="alice")["stage"] == "Interrupted"
    finally:
        public.close()
    private = JobStore(path, run)
    try:
        assert private.result("original") == 42
        assert len(private.history()) == 1
        with pytest.raises(ValueError):
            private.history(owner="alice")
    finally:
        private.close()
    with closing(sqlite3.connect(path, isolation_level=None)) as db:
        assert db.execute("SELECT count(*) FROM details").fetchone()[0] == 0


def test_public_expiry_runs_without_new_requests(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, "_SWEEP_SECONDS", 0.1)
    path = tmp_path / "expiry.sqlite"
    store = JobStore(path, run, public=True)
    try:
        first = store.submit({}, owner="alice")["id"]
        wait(store, first, owner="alice")
        with closing(sqlite3.connect(path, isolation_level=None)) as db:
            db.execute("UPDATE jobs SET finished=1 WHERE id=?", (first,))
        deadline = time.monotonic() + 5
        while store.history(owner="alice") and time.monotonic() < deadline:
            time.sleep(0.05)
        assert not store.history(owner="alice")
        with closing(sqlite3.connect(path, isolation_level=None)) as db:
            assert db.execute("SELECT count(*) FROM details").fetchone()[0] == 0
    finally:
        store.close()


@pytest.mark.parametrize("budget", ["_HISTORY_PER_OWNER", "_HISTORY_TOTAL", "_HISTORY_BYTES"])
def test_public_retention_keeps_latest_run(public, monkeypatch, budget):
    first = public.submit({}, owner="alice")["id"]
    wait(public, first, owner="alice")
    monkeypatch.setattr(jobs, budget, 128 if budget == "_HISTORY_BYTES" else 1)
    second = public.submit({"name": "next"}, owner="alice")["id"]
    wait(public, second, owner="alice")
    # Submission also checks retention before looking up an existing cached run.
    assert public.submit({"name": "next"}, owner="alice")["id"] == second
    assert [s["id"] for s in public.history(owner="alice")] == [second]
    with pytest.raises(KeyError):
        public.detail(first, 7, owner="alice")


def test_public_network_slots_cannot_be_taken_by_rotating_keys(public):
    first = public.submit({"mode": "blocked"}, owner="alice", network="campus")["id"]
    public.submit({}, owner="bob", network="campus")
    with pytest.raises(CapacityError):
        public.submit({}, owner="chris", network="campus")
    public.submit({}, owner="diana", network="other")
    public.cancel(first, owner="alice")
    public.submit({}, owner="chris", network="campus")
