"""Release checks for the hosted API, using real SQLite files and spawned workers."""

import time
from xml.etree import ElementTree

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.protection import RateLimits, network_key
from . import EMT
from .test_api import MIXED
from .test_snapshot import unpack

ORIGIN = "https://bernardorivas.com"
ALICE = {"Origin": ORIGIN, "Authorization": "Bearer " + "a" * 64}
BOB = {"Origin": ORIGIN, "Authorization": "Bearer " + "b" * 64}
SAMPLE = {"name": "Mixed-2", "spec": MIXED, "scope": "single", "seed": 27, "products": ["morse"]}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DB", str(tmp_path / "web.sqlite"))
    with TestClient(create_app(ORIGIN), headers=ALICE) as http:
        yield http


def completed(client, config):
    job = client.post("/api/runs", json=config).raise_for_status().json()
    url = "/api/runs/" + job["id"]
    deadline = time.monotonic() + 185
    while time.monotonic() < deadline:
        status = client.get(url).raise_for_status().json()
        if status["state"] == "completed":
            return url, client.get(url + "/result").raise_for_status().json()
        assert status["state"] in ("queued", "running"), status
        time.sleep(1)
    pytest.fail("Public job did not complete within the worker deadline")


def test_access_headers_body_and_rate(client):
    assert client.get("/healthz", headers={"Authorization": ""}).json() == {"status": "ok"}
    for token in ("", "Bearer local", "Bearer " + "f" * 65):
        assert client.get("/api/runs", headers={"Authorization": token}).status_code == 401
    assert client.get("/api/runs", headers={"Origin": "https://other.example"}).status_code == 403
    preflight = {"Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"}
    assert client.options("/api/runs", headers=preflight).headers["access-control-allow-origin"] == ORIGIN
    assert client.options("/api/runs", headers={**preflight, "Origin": "null"}).status_code == 400
    assert client.get("/docs").status_code == client.get("/").status_code == 404
    assert client.post("/api/network", content=b"text").status_code == 415
    res = client.post("/api/network", headers={"Content-Type": "application/json"},
                      content=iter([b"x" * 32768, b"x" * 32769]))
    assert res.status_code == 413
    for _ in range(8):
        assert client.post("/api/runs", json={**SAMPLE, "owner": "local"}).status_code == 422
    res = client.post("/api/runs", json=SAMPLE, headers=BOB)
    assert res.status_code == 429 and res.headers["retry-after"]
    assert client.get("/api/runs").json() == []


def test_isolated_sampling_and_lookup(client):
    route = "/api/sampling/"
    data = {"spec": MIXED, "ids": [49], "mode": "random", "count": 2, "seed": 1}
    assert client.post(route + "draw", json=data, headers={"Authorization": ""}).status_code == 401
    samples = client.post(route + "draw", json=data).raise_for_status().json()["samples"]
    assert len(samples) == 2
    values = samples[0]["values"]
    assert set(client.post(route + "names", json={"spec": MIXED}).json()["names"]) == set(values)
    assert client.post(route + "locate", json={"spec": MIXED, "values": values}).json() == {"id": 49}
    assert client.get("/api/runs").json() == []
    for _ in range(5):
        assert client.post(route + "draw", json={}).status_code == 422
    assert client.post(route + "draw", json=data).status_code == 429


def test_window_expires(monkeypatch):
    limits = RateLimits()
    monkeypatch.setattr("api.protection.monotonic", lambda: 0)
    assert limits.allow("a", "jobs", 1)
    assert not limits.allow("a", "jobs", 1)
    assert limits.allow("b", "jobs", 1)
    monkeypatch.setattr("api.protection.monotonic", lambda: 60)
    assert limits.allow("a", "jobs", 1)
    assert network_key("2001:db8::1") == network_key("2001:db8::a")
    assert network_key("::ffff:127.0.0.1") == network_key("127.0.0.1")


def test_public_validation_before_queue(client):
    for spec in ("/tmp/network.txt", "A : ~A\nA : A", "\n".join(f"X{i} :" for i in range(7))):
        assert client.post("/api/network", json={"spec": spec}).status_code == 422
    assert client.post("/api/network", json={"spec": EMT}).json()["size"] == 21_563_136
    for config in ({"scope": "all"}, {"scope": "subset", "indices": [0, 1, 2]}, {"products": ["matrix"]}):
        for url in ("/api/estimate", "/api/runs"):
            response = client.post(url, json={**SAMPLE, "spec": EMT, **config})
            assert response.status_code == 422, response.text
    assert client.get("/api/runs").json() == []


def test_private_snapshots_history_and_cache(client):
    url, _ = completed(client, SAMPLE)
    assert client.get("/api/runs", headers=BOB).json() == []
    assert client.get(url).headers["cache-control"] == "private, no-store"
    for suffix in ("", "/result", "/parameters/27", "/snapshot"):
        assert client.get(url + suffix, headers=BOB).status_code == 404
    assert client.post(url + "/cancel", json={}, headers=BOB).status_code == 404
    plane = {"axes": [0, 1], "fixed": [0, 0]}
    assert client.post(url + "/parameters/27/slice", json=plane, headers=BOB).status_code == 404
    assert client.post("/api/runs", json=SAMPLE).json()["id"] == url.split("/")[-1]
    other = client.post("/api/runs", json=SAMPLE, headers=BOB).raise_for_status().json()
    assert not url.endswith(other["id"])
    report = client.get(url + "/snapshot?index=27").raise_for_status().text
    assert b'"initial":27' in unpack(report)
    assert "a" * 64 not in report and "a" * 64 not in unpack(report).decode()


def test_complete_mixed_2(client):
    config = {**SAMPLE, "scope": "all", "products": ["matrix", "cohomology"]}
    estimate = client.post("/api/estimate", json=config).raise_for_status().json()
    assert (estimate["count"], estimate["edges"]) == (1600, 5600)
    url, result = completed(client, config)
    nodes = {node["id"]: node for node in result["nodes"]}
    assert set(nodes) == set(range(1600))
    assert sum(n["essential"] for n in nodes.values()) == 196
    assert result["edges"] == len(result["continuation"]["edges"]) == 5600
    assert all(i in nodes[j]["neighbors"] for i, n in nodes.items() for j in n["neighbors"])
    detail = client.get(url + "/parameters/47").raise_for_status().json()
    assert detail["matrix"]["edges"] == [[2, 0], [2, 1]]
    assert len(detail["field"]["cells"]) == 49
    assert len(ElementTree.fromstring(detail["morse"]["svg"]).findall(".//{*}g[@class='node']")) == 4
    cohomology = result["continuation"]["cohomology"]
    assert (result["types"], result["regions"]) == (13, 45)
    assert cohomology == {"c0": 15168, "c1": 4324, "rank": 4319, "h0": 10849, "h1": 5, "boundary": 0}
    assert cohomology["h0"] - cohomology["h1"] == cohomology["c0"] - cohomology["c1"]


@pytest.mark.parametrize("index,vertices,arrows", [(0, 4, 3), (5390784, 5, 6)])
def test_single_emt_and_slice(client, index, vertices, arrows):
    config = {**SAMPLE, "name": "EMT", "spec": EMT, "seed": index}
    url, result = completed(client, config)
    assert result["info"]["size"] == 21_563_136
    assert [n["id"] for n in result["nodes"]] == [index]
    assert result["nodes"][0]["essential"] is True
    endpoint = url + f"/parameters/{index}"
    detail = client.get(endpoint).raise_for_status().json()
    morse = detail["morse"]
    assert (len(morse["vertices"]), len(morse["edges"])) == (vertices, arrows)
    assert "<svg" in morse["svg"] and detail["field"]["sliced"]
    volume = detail["field"]["volume"]
    assert len(volume["grades"]) == len(volume["masks"]) == 99_225
    query = {"axes": [1, 4], "fixed": detail["field"]["fixed"]}
    plane = client.post(endpoint + "/slice", json=query).raise_for_status().json()
    assert plane["axes"] == [1, 4] and plane["cells"]
    cube_query = {**query, "axes": [4, 0, 1]}
    cube = client.post(endpoint + "/slice", json=cube_query).raise_for_status().json()
    assert cube["axes"] == [4, 0, 1] and "volume" not in cube and len(cube["cells"]) == 315
    assert plane["cells"] == [c for c in cube["cells"] if c["coords"][0] == cube["fixed"][0]]
    ids = {cell["id"] for cell in plane["cells"]}
    assert plane["edges"] == [[x, y] for x, y in cube["edges"] if x in ids and y in ids]
    for axes in ([0, 1, 2, 3], [0, 1, 0], [0, 1, 6], [0, 1, False]):
        assert client.post(endpoint + "/slice", json={**query, "axes": axes}).status_code == 422


def test_slow_body_releases_capacity(monkeypatch):
    import asyncio
    from api.protection import PublicAccess

    monkeypatch.setattr("api.protection.BODY_SECONDS", 0.01)
    middleware = PublicAccess(None, ORIGIN)
    events = []

    async def send(event):
        events.append(event)

    async def stalled():
        await asyncio.sleep(20)

    scope = {"type": "http", "method": "POST", "path": "/api/network",
             "headers": [(k.lower().encode(), v.encode()) for k, v in
                         {**ALICE, "Content-Type": "application/json"}.items()]}
    asyncio.run(middleware(scope, stalled, send))
    assert events[0]["status"] == 408
    assert middleware.active == 0


def test_diagram_render_failure_preserves_numeric_data(client, monkeypatch):
    def unavailable(*args):
        raise ValueError("server path")

    monkeypatch.setattr("api.main.native_svg", unavailable)
    url, _ = completed(client, SAMPLE)
    detail = client.get(url + "/parameters/27").raise_for_status().json()
    assert detail["morse"]["svg"] == ""
    assert "server path" not in detail["morse"]["renderError"]
    assert len(detail["morse"]["vertices"]) == 3 and len(detail["field"]["cells"]) == 49
