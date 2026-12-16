"""Check Studio data against the native DSGRN and PyCHomP objects."""

import json

import DSGRN
import pychomp
import pytest

from api import dynamics

MIXED = "X : (X)(~Y)\nY : (X)(Y)"
RING = "X : ~Z\nY : ~X\nZ : ~Y"


def parameter_graph(spec=MIXED):
    return DSGRN.ParameterGraph(DSGRN.Network(spec, edge_blowup="none"))


def test_parameter_only_does_not_build_a_field(monkeypatch):
    def unexpected(*args, **kwargs):
        pytest.fail("An empty product list must skip dynamics")

    monkeypatch.setattr(DSGRN.Blowup, "CubicalBlowupGraph", unexpected)
    assert dynamics.compute_parameter(parameter_graph(), 47, 3, True, []) == {"index": 47}


@pytest.mark.parametrize("level", range(4))
@pytest.mark.parametrize("prune", [True, False])
def test_native_graph_and_field(level, prune):
    pg = parameter_graph()
    result = dynamics.compute_parameter(pg, 47, level, prune, ["morse"])
    assert set(result) == {"index", "morse", "field"}
    assert json.loads(json.dumps(result)) == result
    graph, stg, grades = DSGRN.Blowup.ConleyMorseGraph(
        pg.parameter(47), level=level, prune_grad=prune, legacy=False
    )
    grid = stg.complex()
    physical = {x for x in grid(2) if not grid.rightfringe(x)}
    ids = {v: graph.vertex_label(v)[0] for v in graph.vertices()}
    morse = result["morse"]
    assert morse["dot"] == DSGRN.Blowup.PlotMorseGraph(graph, label="s:c").source
    assert morse["sinks"] == sum(not graph.adjacencies(v) for v in graph.vertices())
    order = pychomp.Poset(graph)
    minimal = {v for v in order if not any(order.less(u, v) for u in order)}
    assert morse["sinks"] == len(minimal)
    assert {v["grade"] for v in morse["vertices"] if v["sink"]} == minimal
    assert morse["edges"] == sorted([ids[u], ids[v]] for u, v in graph.edges())
    assert [v["id"] for v in morse["vertices"]] == list(range(len(ids)))
    for vertex in morse["vertices"]:
        g = vertex["grade"]
        i, size, ranks = graph.vertex_label(g)
        assert (vertex["id"], vertex["size"], vertex["ranks"]) == (i, size, list(ranks))
        assert vertex["sink"] == (not graph.adjacencies(g))
        assert vertex["support"] == sorted(x for x in physical if grades.value(x) == g)

    field = result["field"]
    assert not field["sliced"] and field["shape"] == [7, 7]
    assert {cell["id"] for cell in field["cells"]} == physical
    for cell in field["cells"]:
        x = cell["id"]
        assert cell["coords"] == grid.coordinates(x)
        assert cell["grade"] == grades.value(x)
        assert cell["morse"] == ids.get(cell["grade"])
    assert field["edges"] == sorted(
        [x, y] for x in physical for y in stg.digraph.adjacencies(x) if y in physical
    )


@pytest.mark.parametrize("spec,i", [(MIXED, 47), (RING, 13)])
def test_matrix_uses_actual_boundary(spec, i):
    pg = parameter_graph(spec)
    result = dynamics.compute_parameter(pg, i, 3, True, ["matrix", "morse"])
    no_matrix = dynamics.compute_parameter(pg, i, 3, True, ["morse"])
    assert result["morse"] == no_matrix["morse"]
    assert result["field"] == no_matrix["field"]
    matrix = result["matrix"]
    _, _, grading = DSGRN.Blowup.ConleyMorseGraph(pg.parameter(i))
    connection = pychomp.ConnectionMatrix(grading)
    basis = connection.complex()
    assert matrix["generators"] == [
        {
            "id": x,
            "grade": connection.value(x),
            "degree": d,
            "boundary": sorted(basis.boundary({x})),
        }
        for d in range(basis.dimension() + 1)
        for x in basis(d)
    ]
    assert matrix["edges"] == sorted([x, y] for x in basis for y in basis.boundary({x}))
    if spec == MIXED:
        # Its zero-index Morse node has no connection-matrix generator.
        assert len(result["morse"]["vertices"]) == 4
        assert len(matrix["generators"]) == 3


def test_independent_products(monkeypatch):
    pg = parameter_graph()
    result = dynamics.compute_parameter(pg, 27, 3, True, ["matrix"])
    assert set(result) == {"index", "matrix"}

    def unexpected(*args, **kwargs):
        pytest.fail("Field-only requests do not require a homology calculation")

    monkeypatch.setattr(DSGRN.Blowup, "ConleyMorseGraphFromSTG", unexpected)
    monkeypatch.setattr(pychomp, "ConnectionMatrix", unexpected)
    result = dynamics.compute_parameter(pg, 27, 3, True, ["field"])
    assert set(result) == {"index", "field"}
    assert all(c["morse"] is None for c in result["field"]["cells"])


def test_slice_matches_the_induced_subgraph(monkeypatch):
    pg = parameter_graph(RING)
    whole = dynamics.compute_parameter(pg, 13, 3, True, ["morse"])
    field = whole["field"]
    assert not field["sliced"] and len(field["cells"]) == 125
    monkeypatch.setattr(dynamics, "_MAX_FIELD_CELLS", 100)
    small = dynamics.compute_parameter(pg, 13, 3, True, ["morse"])
    assert small["morse"] == whole["morse"]
    default_plane = small["field"]
    assert default_plane["sliced"] and len(default_plane["cells"]) == 25
    volume = default_plane.pop("volume")
    assert volume["grades"] == [cell["grade"] for cell in field["cells"]]
    assert len(volume["extra"]) == 12
    # Reconstruct native IDs from the compact indices. The padded and dense strides differ.
    native = [cell["id"] for cell in field["cells"]]
    restored = [[native[i], native[j]] for i, j in volume["extra"]]
    for i, mask in enumerate(volume["masks"]):
        for bit, offset in enumerate((-1, 1, -5, 5, -25, 25, 0)):
            if mask & (1 << bit):
                restored.append([native[i], native[i + offset]])
    assert sorted(restored) == field["edges"]
    assert any(cell["morse"] == 0 for cell in default_plane["cells"])
    assert default_plane == dynamics.compute_slice(
        pg, 13, 3, [0, 1], default_plane["fixed"], whole["morse"]
    )

    plane = dynamics.compute_slice(pg, 13, 3, [2, 0], [0, 3, 0], whole["morse"])
    assert plane["axes"] == [2, 0]
    assert plane["cells"] == [c for c in field["cells"] if c["coords"][1] == 3]
    ids = {c["id"] for c in plane["cells"]}
    assert plane["edges"] == [[x, y] for x, y in field["edges"] if x in ids and y in ids]
    cube = dynamics.compute_slice(pg, 13, 3, [1, 2, 0], [0, 0, 0], whole["morse"])
    assert not cube["sliced"] and cube["cells"] == field["cells"] and cube["edges"] == field["edges"]


def test_three_axes_give_induced_cube_in_a_four_dimensional_grid():
    pg = parameter_graph("X : ~W\nY : ~X\nZ : ~Y\nW : ~Z")
    whole = dynamics.compute_parameter(pg, 40, 3, True, ["morse"])
    cube = dynamics.compute_slice(pg, 40, 3, [3, 2, 0], [0, 3, 0, 0], whole["morse"])
    assert cube["sliced"] and cube["axes"] == [3, 2, 0]
    assert cube["cells"] == [c for c in whole["field"]["cells"] if c["coords"][1] == 3]
    ids = {c["id"] for c in cube["cells"]}
    assert len(ids) == 125
    assert cube["edges"] == [[x, y] for x, y in whole["field"]["edges"] if x in ids and y in ids]


def test_volume_limits_leave_a_usable_slice(monkeypatch):
    pg = parameter_graph(RING)
    monkeypatch.setattr(dynamics, "_MAX_FIELD_CELLS", 100)
    plane = dynamics.compute_parameter(pg, 13, 3, True, ["field"], include_volume=False)["field"]
    assert "volume" not in plane and len(plane["cells"]) == 25
    monkeypatch.setattr(dynamics, "_MAX_VOLUME_CELLS", 124)
    assert dynamics.compute_parameter(pg, 13, 3, True, ["field"])["field"] == plane
    monkeypatch.setattr(dynamics, "_MAX_VOLUME_CELLS", 125)
    monkeypatch.setattr(dynamics, "_MAX_EXTRA_EDGES", 1)
    assert dynamics.compute_parameter(pg, 13, 3, True, ["field"])["field"] == plane
    monkeypatch.setattr(dynamics, "_MAX_SLICE_CELLS", 100)
    with pytest.raises(ValueError, match="budget"):
        dynamics.compute_slice(pg, 13, 3, [0, 1, 2], [0, 0, 0])


def test_invalid_indices_and_products():
    pg = parameter_graph()
    for i, level, products in [(-1, 3, []), (pg.size(), 3, []), (0, 4, []), (47, 3, ["other"])]:
        with pytest.raises(ValueError):
            dynamics.compute_parameter(pg, i, level, True, products)
    pg = parameter_graph(RING)
    for axes, fixed in [
        ([0], [1, 1, 1]),
        ([0, 1, 0], [1, 1, 1]),
        ([1, 2, 3], [1, 1, 1]),
        ([False, 1, 2], [1, 1, 1]),
        ([0, 1, 2, 0], [1, 1, 1]),
        ([0, 0], [1, 1, 1]),
        ([0, 3], [1, 1, 1]),
        ([0, 1], [0, 1]),
        ([0, 1], [1, 1, 5]),
    ]:
        with pytest.raises(ValueError):
            dynamics.compute_slice(pg, 13, 3, axes, fixed)
