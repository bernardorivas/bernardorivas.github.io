"""Exercise Studio through its HTTP API, including the real worker and Graphviz."""

import time
from xml.etree import ElementTree

import pytest

from . import EMT

pytest.importorskip("fastapi")
pytest.importorskip("httpx")
from fastapi.testclient import TestClient

from api.main import app

MIXED = "X : (X)(~Y)\nY : (X)(Y)"


@pytest.fixture(autouse=True)
def temporary_database(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DB", str(tmp_path / "runs.sqlite"))


def wait_for_completion(client, url):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        status = client.get(url).raise_for_status().json()
        if status["state"] == "completed":
            assert status["done"] == status["total"] > 0
            return status
        assert status["state"] in ("queued", "running"), status
        time.sleep(0.05)
    pytest.fail(f"Worker timed out: {status}")


def test_private_api_does_not_accept_calls_from_other_sites():
    address = "http://127.0.0.1:3000"
    with TestClient(app, base_url=address) as client:
        for origin in ("https://bernardorivas.com", "http://127.0.0.1:8915", "null"):
            headers = {"Origin": origin}
            assert client.post("/api/network", headers=headers, json={"spec": MIXED}).status_code == 403
            assert client.post("/api/runs/any/cancel", headers=headers).status_code == 403
        assert client.get("/api/runs", headers={"Sec-Fetch-Site": "same-site"}).status_code == 403
        result = client.post("/api/network", headers={"Origin": address}, json={"spec": MIXED})
        assert result.raise_for_status().json()["size"] == 1600
        assert result.headers["Cache-Control"] == "private, no-store"
        assert result.headers["X-Frame-Options"] == "DENY"


def test_invalid_network_and_selection_never_create_a_run():
    with TestClient(app) as client:
        assert client.get("/api/runs", headers={"Host": "unrelated.example"}).status_code == 400
        for spec in ("X : (X", "X : Y", "X = X"):
            response = client.post("/api/network", json={"spec": spec})
            assert response.status_code == 422 and response.json()["detail"]

        config = {"spec": MIXED, "name": "Mixed-2", "scope": "subset", "products": []}
        for indices in ([], [-1], [27, 1600], [True], [27.5], ["47"]):
            response = client.post("/api/runs", json={**config, "indices": indices})
            assert response.status_code == 422 and response.json()["detail"]
        assert client.get("/api/runs").json() == []


def test_emt_estimate_limits_the_selection_without_computing_it():
    config = {"name": "EMT", "spec": EMT, "scope": "all", "products": ["morse"]}
    with TestClient(app) as client:
        info = client.post("/api/network", json={"spec": config["spec"]}).raise_for_status().json()
        assert info["size"] == 21_563_136
        rejected = client.post("/api/estimate", json=config)
        assert rejected.status_code == 422 and "limit" in rejected.json()["detail"].lower()
        config.update(scope="single", seed=184)
        estimate = client.post("/api/estimate", json=config).raise_for_status().json()
        assert (estimate["count"], estimate["edges"]) == (1, 0)
        assert all(estimate[k] > 0 for k in ("seconds", "memoryMB", "bytes"))
        assert client.get("/api/runs").json() == []


def test_boolean_study_preserves_flags_from_inspection_through_results():
    spec = "X:(X)(~Y):B\nY : (X)(Y) : EB"
    config = {"name": "Boolean", "spec": spec, "scope": "all", "products": ["morse", "matrix"]}
    with TestClient(app) as client:
        info = client.post("/api/network", json={"spec": spec}).raise_for_status().json()
        assert [f["essential"] for f in info["factors"]] == [False, True]
        assert all(f["boolean"] for f in info["factors"])
        estimate = client.post("/api/estimate", json=config).raise_for_status().json()
        assert info["size"] == estimate["count"] == estimate["edges"] == 48
        url = "/api/runs/" + client.post("/api/runs", json=config).raise_for_status().json()["id"]
        assert wait_for_completion(client, url)["config"]["spec"] == spec
        result = client.get(url + "/result").raise_for_status().json()
        assert result["info"] == info
        assert sum(n["essential"] for n in result["nodes"]) == 16
        assert result["nodes"][0]["neighbors"] == [12, 24]
        detail = client.get(url + "/parameters/0").raise_for_status().json()
        assert detail["hex"] == ["00", "C0"]
        assert detail["matrix"]["generators"] and detail["morse"]["svg"]


def test_graph_only_subset_preserves_ambient_essential_status():
    config = {"name": "Mixed-2", "spec": MIXED, "scope": "subset", "indices": [126, 0], "products": []}
    with TestClient(app) as client:
        job = client.post("/api/runs", json=config).raise_for_status().json()
        url = "/api/runs/" + job["id"]
        wait_for_completion(client, url)
        assert client.get(url + "/result").raise_for_status().json()["nodes"] == [
            {"id": 126, "essential": True, "neighbors": []},
            {"id": 0, "essential": False, "neighbors": []},
        ]


def test_mixed_subset_with_continuation_and_persisted_details():
    pytest.importorskip("DSGRN_sheaves")
    config = {
        "name": "Mixed-2",
        "spec": MIXED,
        "scope": "subset",
        "indices": [27, 47],
        "products": ["cohomology", "matrix"],
    }
    with TestClient(app) as client:
        estimate = client.post("/api/estimate", json=config).raise_for_status().json()
        assert (estimate["count"], estimate["edges"]) == (2, 1)
        job = client.post("/api/runs", json=config).raise_for_status().json()
        url = f"/api/runs/{job['id']}"
        status = wait_for_completion(client, url)
        result = client.get(url + "/result").raise_for_status().json()
        assert result["info"]["size"] == 1600
        assert result["types"] == result["regions"] == 2
        assert result["edges"] == 1
        assert [(n["id"], n["neighbors"], n["sinks"], n["sets"]) for n in result["nodes"]] == [
            (27, [47], 2, 3),
            (47, [27], 2, 4),
        ]
        (edge,) = result["continuation"]["edges"]
        assert (edge["a"], edge["b"]) == (27, 47)
        split = next(c for c in edge["columns"] if c["cells"] == 9)
        assert (split["left"], split["right"]) == ([0], [0, 2])
        assert result["continuation"]["cohomology"] == {
            "c0": 10,
            "c1": 7,
            "rank": 7,
            "h0": 3,
            "h1": 0,
            "boundary": 2,
        }

        # Parameter 26 exists in the network but was outside this study.
        assert client.get(url + "/parameters/26").status_code == 404
        detail_url = url + "/parameters/47"
        detail = client.get(detail_url).raise_for_status().json()
        assert detail["index"] == 47
        assert len(detail["field"]["cells"]) == 49
        assert len(detail["matrix"]["generators"]) == 3
        assert detail["matrix"]["edges"] == [[2, 0], [2, 1]]
        morse = detail["morse"]
        assert "dot" not in morse
        assert any(v["ranks"] == [0, 0, 0] and v["size"] == 8 for v in morse["vertices"])
        svg = ElementTree.fromstring(morse["svg"])
        assert svg.tag == "{http://www.w3.org/2000/svg}svg"
        assert len(svg.findall(".//{*}g[@class='node']")) == 4
        plane = client.post(detail_url + "/slice", json={"axes": [0, 1], "fixed": [0, 0]})
        assert plane.raise_for_status().json()["edges"] == detail["field"]["edges"]
        for coords in ([0, 7], [False, 0], [0]):
            invalid = client.post(detail_url + "/slice", json={"axes": [0, 1], "fixed": coords})
            assert invalid.status_code == 422

    # Changing product order and requesting an implied product reuse the stored run.
    config["products"] = ["matrix", "morse", "cohomology"]
    config["indices"] = [27, 27, 47]
    with TestClient(app) as reopened:
        assert reopened.post("/api/runs", json=config).raise_for_status().json() == status
        assert reopened.get("/api/runs").json() == [status]
        assert reopened.get(url + "/result").json() == result
        assert reopened.get(detail_url).json() == detail


def test_server_cannot_interrupt_another_scheduler():
    import asyncio

    from api.main import lifespan

    async def second_server():
        async with lifespan(app):
            pytest.fail("Second scheduler started")

    with TestClient(app) as client:
        with pytest.raises(RuntimeError, match="one Studio server"):
            asyncio.run(second_server())
        assert client.get("/api/runs").raise_for_status().json() == []


def test_missing_sheaves_reported_before_launch(monkeypatch):
    monkeypatch.setattr("api.study.find_spec", lambda name: None)
    with TestClient(app) as client:
        config = {"name": "Mixed-2", "spec": MIXED, "scope": "all", "products": ["continuation"]}
        response = client.post("/api/runs", json=config)
        assert response.status_code == 422
        assert "DSGRN_sheaves" in response.json()["detail"]
        assert not client.get("/api/runs").json()
