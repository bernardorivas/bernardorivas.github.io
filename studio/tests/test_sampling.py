"""Integration of named switching parameters with native graphs and saved computations."""

import json
from math import isclose

import DSGRN as D
import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.networks import parse_network
from api.ParameterGeometry import locate_parameter
from api.sampling import Draw, evaluate
from . import EMT
from .test_api import MIXED, wait_for_completion


def point(t=2.5):
    return {
        "L[X->X]": 1, "L[Y->X]": 1, "L[X->Y]": 1, "L[Y->Y]": 1,
        "U[X->X]": 2, "U[Y->X]": 3, "U[X->Y]": 3, "U[Y->Y]": 2,
        "T[X->X]": t, "T[X->Y]": 4, "T[Y->X]": 2.5, "T[Y->Y]": 7,
    }


def draw(spec=MIXED, ids=(49,), mode="representative", **opts):
    data = Draw(spec=spec, ids=list(ids), mode=mode, **opts)
    return evaluate("draw", data.model_dump(), public=False)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("STUDIO_DB", str(tmp_path / "private.sqlite"))
    with TestClient(app) as http:
        yield http


def test_location_and_computation(client):
    def locate(x):
        return client.post("/api/sampling/locate", json={"spec": MIXED, "values": x})

    assert locate(point(1.98)).json() == {"id": 50}
    assert locate(point(2.02)).json() == {"id": 49}
    for bad in (point(2), point(2 + 1e-13), point(4), point(False), point(0), point("1"),
                {**point(), "bad": 2}, {"L[X->X]": 1}):
        assert locate(bad).status_code == 422
    assert "T[X->X]" in locate(point(2)).json()["detail"]
    config = {"spec": MIXED, "scope": "single", "name": "Imported", "seed": 49,
              "products": ["morse", "matrix"], "point": point()}
    for changes in ({"seed": 50}, {"point": point(2)}, {"scope": "all"}):
        assert client.post("/api/runs", json={**config, **changes}).status_code == 422
    job = client.post("/api/runs", json=config).raise_for_status().json()
    url = "/api/runs/" + job["id"]
    assert wait_for_completion(client, url)["config"]["point"] == point()
    detail = client.get(url + "/parameters/49").raise_for_status().json()
    assert detail["Parameter"] == point()
    assert sorted(v["size"] for v in detail["morse"]["vertices"]) == [1, 14]
    assert detail["matrix"] and detail["field"]
    assert client.get("/api/runs").json()[0]["config"]["point"] == point()


def test_native_round_trip_and_selection():
    for spec, ids in [(MIXED, range(1600)), (EMT, [0, 5390784])]:
        pg, _ = parse_network(spec)
        sampler = D.ParameterSampler(pg.network())
        for index in ids:
            raw = json.loads(sampler.sample(pg.parameter(index)))["Parameter"]
            assert locate_parameter(pg, raw) == index
        coverage = draw(spec, ids, "screen")
        assert coverage["compatible"] == list(ids)
        assert not coverage["unresolved"] and not coverage["samples"]


def test_fold_changes_and_bounds():
    rules = [{"left": "U[X->X]", "op": "=", "factor": 3, "right": "L[X->X]"},
             {"left": "U[Y->X]", "op": "=", "factor": 2, "right": "L[Y->X]"}]
    result = draw(ids=[49, 50], mode="random", constraints=rules, count=8, seed=17, margin=0.05)
    assert result["excluded"] == [49] and result["compatible"] == [50]
    assert result == draw(ids=[49, 50], mode="random", constraints=rules, count=8, seed=17, margin=0.05)
    for sample in result["samples"]:
        v = sample["values"]
        assert isclose(v["U[X->X]"], 3 * v["L[X->X]"])
        assert isclose(v["U[Y->X]"], 2 * v["L[Y->X]"])
    assert len(result["samples"]) == 8
    assert [p["id"] for p in draw(ids=[49, 50], mode="pair")["samples"]] == [49, 50]
    with pytest.raises(ValueError, match="adjacent"):
        draw(ids=[49, 47], mode="pair")
    ranges = draw(mode="ranges", constraints=[{"left": "T[X->X]", "op": "=", "factor": 2}])
    assert ranges["ranges"]["T[X->X]"] == (2, 2)
    for key, (lo, hi) in ranges["ranges"].items():
        assert lo - 1e-9 <= ranges["samples"][0]["values"][key] <= hi + 1e-9


def test_mixed_sums_and_restrictions():
    spec = "X : (X + ~Y)\nY : (X)(Y)"
    pg, _ = parse_network(spec)
    batch = draw(spec, mode="random", seed=32, count=3)
    assert batch["method"] == "direct"
    assert len(batch["samples"]) == 3
    assert all(locate_parameter(pg, s["values"]) == 49 for s in batch["samples"])
    failure = draw(spec, constraints=[{"left": "T[X->X]", "op": "=", "factor": 500}])
    assert failure["unresolved"] == [49] and not failure["excluded"]
    with pytest.raises(ValueError, match="Boolean"):
        draw("X : X : B", [0])
    with pytest.raises(ValueError, match="essential"):
        locate_parameter(parse_network(MIXED.replace("\n", " : E\n") + " : E")[0], point())


def test_volume_draws_over_mixed_graph():
    batch = draw(ids=range(1600), mode="volume", seed=77, count=40)
    pg, _ = parse_network(MIXED)
    assert len(batch["samples"]) == 40
    assert len(set(p["id"] for p in batch["samples"])) > 1
    assert all(locate_parameter(pg, p["values"]) == p["id"] for p in batch["samples"])


def test_sampling_limits(client):
    for patch in ({"ids": [-1]}, {"ids": [True]}, {"ids": [1] * 2001},
                  {"count": 101}, {"seed": -1}, {"lower": 0}, {"margin": 10},
                  {"constraints": [{"left": "x", "op": "==", "factor": 1}]}):
        response = client.post("/api/sampling/draw", json={"spec": MIXED, "ids": [49], "mode": "random", **patch})
        assert response.status_code == 422
    with pytest.raises(ValueError, match="public service"):
        evaluate("draw", Draw(spec=MIXED, ids=list(range(129)), mode="screen").model_dump(), public=True)
