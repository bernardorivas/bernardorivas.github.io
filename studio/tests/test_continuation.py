"""Check the streamed graph against the ordinary dim=1 DSGRN sheaf."""

import json

import DSGRN
import pytest

from api import continuation

sheaves = pytest.importorskip("DSGRN_sheaves")


def mixed():
    spec = "X : (X)(~Y)\nY : (X)(Y)"
    return DSGRN.ParameterGraph(DSGRN.Network(spec, edge_blowup="none"))


def compute(pg, ids, level=3, prune=True, cohomology=True):
    updates = []
    result = continuation.compute_continuation(
        pg, ids, level, prune, cohomology, lambda done, total: updates.append((done, total))
    )
    total = len(set(ids)) + len(result["edges"])
    assert updates == [(n, total) for n in range(total + 1)]
    assert json.loads(json.dumps(result, allow_nan=False)) == result
    return result


@pytest.mark.parametrize("level", range(4))
@pytest.mark.parametrize("prune", [True, False])
def test_matches_cleaned_sheaf(level, prune):
    pg = mixed()
    ids = [26, 27, 30, 47, 426]
    result = compute(pg, ids, level, prune)
    pc, stgs = sheaves.build_parameter_complex(pg, ids, dim=1, level=level)
    mode = "some" if prune else "none"
    shf = sheaves.clean_stalks(sheaves.attractor_sheaf(pc, stgs, prune_grad=mode))
    graphs = sheaves.build_morse_dict(pc, stgs, prune_grad=mode)
    endpoints = {sheaves.top_cech_cell(pg, i, dim=1): i for i in ids}

    expected = []
    for face in shf.grading[0]:
        incident = sorted(pc.adjacencies(face), key=endpoints.get)
        if len(incident) == 1:
            continue
        left, right = incident
        columns = []
        for k, support in enumerate(shf.stalk(face)):
            col = {"grade": shf.morse_grades[face][k], "cells": len(support)}
            for side, target in (("left", left), ("right", right)):
                matrix = shf.restriction(face, target)
                col[side] = sorted(
                    graphs[target].vertex_label(v)[0]
                    for r, v in enumerate(shf.morse_grades[target])
                    if matrix[r, k]
                )
            columns.append(col)
        expected.append({"a": endpoints[left], "b": endpoints[right], "columns": columns})
    assert result["edges"] == sorted(expected, key=lambda e: (e["a"], e["b"]))

    h0, h1 = sheaves.betti_numbers(shf)
    c0, c1 = [sum(len(shf.stalk(cell)) for cell in cells) for cells in shf.grading]
    assert result["cohomology"] == {
        "h0": h0,
        "h1": h1,
        "rank": c0 - h0,
        "c0": c0,
        "c1": c1,
        "boundary": len(shf.grading[0]) - len(expected),
    }


def test_display_ids_and_one_sided_restrictions():
    result = compute(mixed(), [47, 30, 27, 27], cohomology=False)
    assert result["cohomology"] is None
    edges = {(e["a"], e["b"]): e["columns"] for e in result["edges"]}
    assert set(edges) == {(27, 30), (27, 47)}
    assert any(c["left"] == [1, 2] and not c["right"] for c in edges[27, 30])
    split = next(c for c in edges[27, 47] if c["cells"] == 9)
    assert (split["left"], split["right"]) == ([0], [0, 2])


def test_eviction_leaves_cycle_and_isolated_region_intact(monkeypatch):
    pg = DSGRN.ParameterGraph(DSGRN.Network("X : ~Y\nY : ~X", edge_blowup="none"))
    ids = [0, 1, 3, 4, 8]
    result = compute(pg, ids, level=0)
    assert len(result["edges"]) == 4
    # The four sides of the square have one dependence over GF(2).
    # The isolated region contributes a single one-sided identity column.
    assert result["cohomology"] == {
        "c0": 5,
        "c1": 5,
        "rank": 4,
        "h0": 1,
        "h1": 1,
        "boundary": 1,
    }
    monkeypatch.setattr(continuation, "_CACHED_TOP_CELLS", 1)
    assert compute(pg, ids, level=0) == result


@pytest.mark.parametrize("ids, level", [([], 3), ([-1], 3), ([1600], 3), ([27], 4)])
def test_invalid_selection(ids, level):
    with pytest.raises(ValueError):
        compute(mixed(), ids, level)
